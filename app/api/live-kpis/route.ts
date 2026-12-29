// app/api/live-kpis/route.ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

import { byLinePlace, finishedUnits, outputByLine } from "@/lib/line-output";
import { loadOpenShifts } from "@/lib/open-shifts";
import { machineState } from "@/lib/live-machines";
import type { LastWindow } from "@/lib/live-machines";
import { pickShift } from "@/lib/shifts";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getReportPlant, ReportPlantError } from "@/lib/report-plant";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error("Missing Supabase env vars for live KPIs");
  }

  return createClient(url, key, {
    auth: { persistSession: false },
    db: { schema: "liwa" },
  });
}

/* ===== Tipos ===== */

type ShiftRow = {
  shift_instance_id: string;
  plant_id: string;
  shift_date: string | null;
  starts_at: string;
  ends_at: string;
  schedule_timezone: string | null;
  shift_templates: { name: string | null } | null;
  shift_instance_lines: { line_id: string }[];
};

type BaseRow = {
  shift_instance_id: string;
  line_id: string | null;
  machine_id: string | null;
  good_units: number | null;
  scrap_units: number | null;
  run_time_s: number | null;
  quality: string | number | null;
  performance: string | number | null;
};

type MachineRow = {
  id: string;
  code: string | null;
  name: string | null;
  line_id: string | null;
  is_active: boolean | null;
  is_line_output: boolean | null;
  line_position: number | null;
  production: (LastWindow & { shift_instance_id: string })[];
};

type LineRow = {
  id: string;
  code: string;
};

type LineAgg = {
  linePlanned: number;
  good: number;
  scrap: number;
  wA: number;
  wP: number;
  wQ: number;
  weight: number;
  seenShifts: Map<string, number>;
};

/* Helpers */

function clamp01OrNull(n: number | null | undefined): number | null {
  if (n == null || !Number.isFinite(n)) return null;
  const v = Number(n);
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

export async function GET(req: NextRequest) {
  const supabase = admin();

  try {
    const { searchParams } = new URL(req.url);

    const orgIdFilter = searchParams.get("org_id");
    const plantFilter = searchParams.get("plant_id");
    const nowParam = searchParams.get("now"); // opcional para pruebas
    const plant = await getReportPlant(plantFilter, true);
    if (orgIdFilter && orgIdFilter !== plant.orgId) {
      return NextResponse.json({ ok: false, error: "Organización no disponible para la planta." }, { status: 403 });
    }

    // 1) Momento de referencia: ahora (o el que pases en ?now=...)
    const nowTs = nowParam ? new Date(nowParam) : new Date();
    if (Number.isNaN(nowTs.getTime())) {
      throw new Error("Parámetro 'now' inválido");
    }
    const nowIso = nowTs.toISOString();

    // 2) Turnos activos: puede haber varios a la vez, cada uno con sus líneas
    const { data: shiftRows, error: errShift } = await supabase
      .from("shift_instances")
      .select("shift_instance_id:id, plant_id, shift_date, starts_at, ends_at, schedule_timezone, shift_templates(name), shift_instance_lines(line_id)")
      .eq("org_id", plant.orgId)
      .eq("plant_id", plant.id)
      .lte("starts_at", nowIso)
      .gt("ends_at", nowIso)
      .order("starts_at", { ascending: true });
    if (errShift) throw errShift;
    const shifts = (shiftRows ?? []) as unknown as ShiftRow[];
    const shiftIds = shifts.map((s) => s.shift_instance_id);
    const firstStart = shifts.length ? shifts[0].starts_at : nowIso;

    // 3) Líneas, OEE por máquina y máquinas con su último dato, en paralelo
    const [linesRes, baseRes, machinesRes, openProgress] = await Promise.all([
      supabase.from("lines").select("id, code").eq("org_id", plant.orgId).eq("plant_id", plant.id),
      supabase
        .from("v_oee_by_shift")
        .select("shift_instance_id, line_id, machine_id, good_units, scrap_units, run_time_s, quality, performance")
        .eq("org_id", plant.orgId)
        .in("shift_instance_id", shiftIds),
      supabase
        .from("machines")
        .select("id, code, name, line_id, is_active, is_line_output, line_position, production(shift_instance_id, ts_start, ts_end, run_time_s, good_units, scrap_units)")
        .eq("org_id", plant.orgId)
        .eq("plant_id", plant.id)
        .not("is_active", "is", false)
        .eq("production.org_id", plant.orgId)
        .eq("production.plant_id", plant.id)
        .gte("production.ts_start", firstStart)
        .order("ts_start", { referencedTable: "production", ascending: false })
        .limit(1, { referencedTable: "production" })
        .order("code"),
      loadOpenShifts(supabase, plant.orgId, shifts, nowTs.getTime()),
    ]);
    for (const { error } of [linesRes, baseRes, machinesRes]) if (error) throw error;

    const codeByLine: Record<string, string> = {};
    for (const l of (linesRes.data ?? []) as LineRow[]) codeByLine[l.id] = l.code;
    const base = (baseRes.data ?? []) as BaseRow[];

    // 4) Agregar por línea con lo transcurrido de cada turno
    const byLine = new Map<string, LineAgg>();
    const unitsByMachine = new Map<string, { good: number; scrap: number }>();

    for (const row of base) {
      const lineId = row.line_id;
      if (!lineId) continue;
      const agg = byLine.get(lineId) ?? {
        linePlanned: 0, good: 0, scrap: 0, wA: 0, wP: 0, wQ: 0, weight: 0, seenShifts: new Map<string, number>(),
      };
      byLine.set(lineId, agg);

      const good = Number(row.good_units ?? 0);
      const scrap = Number(row.scrap_units ?? 0);
      agg.good += good;
      agg.scrap += scrap;
      if (row.machine_id) unitsByMachine.set(`${row.shift_instance_id}|${row.machine_id}`, { good, scrap });

      const progress = openProgress(row);
      if (!progress || progress.planned <= 0) continue;
      const planned = progress.planned;
      agg.wA += (progress.availability ?? 0) * planned;
      if (row.performance != null) agg.wP += Number(row.performance) * planned;
      if (row.quality != null) agg.wQ += Number(row.quality) * planned;
      agg.weight += planned;

      // La línea cuenta una vez por turno, con la máquina de más tiempo planificado.
      const counted = agg.seenShifts.get(row.shift_instance_id) ?? 0;
      if (planned > counted) {
        agg.linePlanned += planned - counted;
        agg.seenShifts.set(row.shift_instance_id, planned);
      }
    }

    // 5) Máquinas dadas de alta en LIWA, con lo último que han enviado
    const machineRows = (machinesRes.data ?? []) as unknown as MachineRow[];
    const outputs = outputByLine(machineRows);
    const machines = machineRows.map((m) => {
      const shift = pickShift(shifts, m.line_id);
      const last = m.production.find((p) => p.shift_instance_id === shift?.shift_instance_id) ?? null;
      const units = unitsByMachine.get(`${shift?.shift_instance_id}|${m.id}`);
      return {
        id: m.id,
        code: m.code ?? m.name ?? "—",
        name: m.name,
        line_code: m.line_id ? codeByLine[m.line_id] ?? null : null,
        is_output: !!m.line_id && outputs.get(m.line_id)?.id === m.id,
        line_position: m.line_position,
        units_good: units?.good ?? 0,
        units_scrap: units?.scrap ?? 0,
        ...machineState(nowTs.getTime(), shift ? Date.parse(shift.starts_at) : null, last),
      };
    });
    // Por línea y en el orden en que pasa el producto; las que no tienen línea, al final
    machines.sort((a, b) =>
      Number(!a.line_code) - Number(!b.line_code) ||
      (a.line_code ?? "").localeCompare(b.line_code ?? "") ||
      byLinePlace(a, b));

    const rowsOut: any[] = [];

    for (const [lineId, agg] of byLine.entries()) {
      const totalUnits = agg.good + agg.scrap;

      const qualityRaw =
        agg.weight > 0 && agg.wQ > 0 ? agg.wQ / agg.weight : null;
      const performanceRaw =
        agg.weight > 0 && agg.wP > 0 ? agg.wP / agg.weight : null;
      const availabilityRaw =
        agg.weight > 0 && agg.wA > 0 ? agg.wA / agg.weight : null;

      const quality = clamp01OrNull(qualityRaw);
      const performance = clamp01OrNull(performanceRaw);
      const availability = clamp01OrNull(availabilityRaw);

      let oee: number | null = null;
      if (quality != null && performance != null && availability != null) {
        oee = quality * performance * availability;
      }

      rowsOut.push({
        line_code: (codeByLine[lineId] || "—").toUpperCase(),
        plant_id: plant.id,
        planned_runtime_sec: agg.linePlanned,
        availability,
        performance,
        quality,
        oee,
        units_total: totalUnits,
        units_good: agg.good,
        units_scrap: agg.scrap,
        units_rework: 0,
        output_machine: outputs.get(lineId)?.code ?? null,
        units_finished_shift: finishedUnits(base, lineId, outputs.get(lineId)),
      });
    }

    rowsOut.sort((a, b) => a.line_code.localeCompare(b.line_code));

    return NextResponse.json({
      ok: true,
      now: nowIso,
      plant_name: plant.name,
      timezone: plant.timezone,
      shifts: shifts.map((s) => ({
        id: s.shift_instance_id,
        name: s.shift_templates?.name ?? "Turno",
        shift_date: s.shift_date,
        starts_at: s.starts_at,
        ends_at: s.ends_at,
        timezone: s.schedule_timezone ?? plant.timezone,
        lines: s.shift_instance_lines.map((l) => codeByLine[l.line_id]).filter(Boolean).sort(),
      })),
      rows: rowsOut,
      machines,
    });
  } catch (err: any) {
    if (err instanceof ReportPlantError) return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    console.error("live-kpis endpoint error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Unexpected error" },
      { status: 500 }
    );
  }
}

