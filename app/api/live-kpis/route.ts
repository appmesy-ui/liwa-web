// app/api/live-kpis/route.ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

import { PLANNED_PRODUCTION, plannedSeconds } from "@/lib/planned-stops";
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
  org_id: string | null;
  plant_id: string | null;
  template_id: string | null;
  shift_date: string | null;
  starts_at: string;
  ends_at: string;
  schedule_timezone: string | null;
};

type BaseRow = {
  shift_instance_id: string;
  line_id: string | null;
  machine_id: string | null;
  good_units: number | null;
  scrap_units: number | null;
  planned_time_s: number | null;
  run_time_s: number | null;
  ideal_cycle_s: string | number | null;
  quality: string | number | null;
  performance: string | number | null;
  availability: string | number | null;
};

type LineRow = {
  id: string;
  code: string;
};

type LineAgg = {
  line_id: string;
  plant_id: string | null;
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

    // 2) Buscar el turno ACTIVO con los límites canónicos materializados
    const shiftQ = supabase
      .from("shift_instances")
      .select(
        [
          "shift_instance_id:id",
          "org_id",
          "plant_id",
          "template_id",
          "shift_date",
          "starts_at",
          "ends_at",
          "schedule_timezone",
        ].join(",")
      )
      .eq("org_id", plant.orgId)
      .eq("plant_id", plant.id)
      .lte("starts_at", nowIso)
      .gt("ends_at", nowIso)
      .order("starts_at", { ascending: false })
      .limit(1);


    const { data: shiftRows, error: errShift } = (await shiftQ) as any;
    if (errShift) {
      console.error("Error loading active shift in live-kpis:", errShift);
      throw errShift;
    }

    const shifts: ShiftRow[] = (shiftRows || []) as ShiftRow[];
    const activeShift = shifts[0] ?? null;

    // Si no hay turno activo → devolvemos sólo info de tiempo y nulls de KPIs
    if (!activeShift) {
      return NextResponse.json({
        ok: true,
        now: nowIso,
        plant_name: plant.name,
        timezone: plant.timezone,
        active_shift: null,
        window: null,
        rows: [],
      });
    }

    const shiftStart = new Date(activeShift.starts_at);
    const shiftEnd = new Date(activeShift.ends_at);

    // Ventana live: desde inicio de turno hasta ahora (acotado al fin del turno)
    const fromTs = shiftStart;
    const toTs = nowTs > shiftEnd ? shiftEnd : nowTs;

    const fromIso = fromTs.toISOString();
    const toIso = toTs.toISOString();

    const elapsedSec = Math.max(
      0,
      Math.floor((toTs.getTime() - fromTs.getTime()) / 1000)
    );
    const shiftTotalSec = Math.max(
      0,
      Math.floor((shiftEnd.getTime() - shiftStart.getTime()) / 1000)
    );

    // 3) Cargar base OEE por máquina+turno desde v_oee_by_shift
    const { data: base, error: errBase } = await supabase
      .from("v_oee_by_shift")
      .select(
        "shift_instance_id, line_id, machine_id, good_units, scrap_units, planned_time_s, run_time_s, ideal_cycle_s, quality, performance, availability"
      )
      .eq("shift_instance_id", activeShift.shift_instance_id);

    if (errBase) {
      console.error("Error loading v_oee_by_shift in live-kpis:", errBase);
      throw errBase;
    }

    if (!base || base.length === 0) {
      // No hay producción todavía, pero sí turno activo
      return NextResponse.json({
        ok: true,
        now: nowIso,
        plant_name: plant.name,
        timezone: activeShift?.schedule_timezone ?? plant.timezone,
        active_shift: activeShift,
        window: {
          from: fromIso,
          to: toIso,
          elapsed_sec: elapsedSec,
          shift_total_sec: shiftTotalSec,
        },
        rows: [],
      });
    }

    // 4) Cargar líneas para códigos L1, L2...
    const { data: lineRows, error: errLines } = await supabase
      .from("lines")
      .select("id, code")
      .eq("org_id", plant.orgId)
      .eq("plant_id", plant.id);

    if (errLines) {
      console.error("Error loading lines in live-kpis:", errLines);
      throw errLines;
    }

    const codeByLine: Record<string, string> = {};
    (lineRows || []).forEach((ln) => {
      const l = ln as LineRow;
      codeByLine[l.id] = l.code;
    });

    // Horario de producción por línea: los paros programados no cuentan, igual que al cerrar el turno.
    const { data: windows, error: errWindows } = await supabase
      .from("planned_windows")
      .select("line_id, start_ts, end_ts")
      .eq("org_id", plant.orgId)
      .eq("motivo", PLANNED_PRODUCTION)
      .in("line_id", Object.keys(codeByLine))
      .lt("start_ts", activeShift.ends_at)
      .gt("end_ts", activeShift.starts_at);
    if (errWindows) throw errWindows;
    const plannedByLine: Record<string, { start: number; end: number }[]> = {};
    for (const w of (windows ?? []) as { line_id: string; start_ts: string; end_ts: string }[]) {
      (plannedByLine[w.line_id] ??= []).push({ start: Date.parse(w.start_ts), end: Date.parse(w.end_ts) });
    }

    // Paros planificados (también los clasificados así) de cada máquina o de toda su línea.
    const { data: stops, error: errStops } = await supabase
      .from("events")
      .select("line_id, machine_id, started_at, ended_at")
      .eq("org_id", plant.orgId)
      .eq("plant_id", plant.id)
      .eq("is_planned", true)
      .not("ended_at", "is", null)
      .lt("started_at", activeShift.ends_at)
      .gt("ended_at", activeShift.starts_at);
    if (errStops) throw errStops;
    const plannedStops = (stops ?? []) as { line_id: string | null; machine_id: string | null; started_at: string; ended_at: string }[];

    // 5) Agregar por línea, recalculando Availability para la ventana [fromTs, toTs]
    const byLine = new Map<string, LineAgg>();

    for (const rowAny of base as BaseRow[]) {
      const lineId = rowAny.line_id;
      if (!lineId) continue;

      let agg = byLine.get(lineId);
      if (!agg) {
        agg = {
          line_id: lineId,
          plant_id: activeShift.plant_id,
          linePlanned: 0,
          good: 0,
          scrap: 0,
          wA: 0,
          wP: 0,
          wQ: 0,
          weight: 0,
          seenShifts: new Map<string, number>(),
        };
        byLine.set(lineId, agg);
      }

      const good = Number(rowAny.good_units ?? 0);
      const scrap = Number(rowAny.scrap_units ?? 0);
      const qVal =
        rowAny.quality !== null && rowAny.quality !== undefined
          ? Number(rowAny.quality)
          : null;
      const pVal =
        rowAny.performance !== null && rowAny.performance !== undefined
          ? Number(rowAny.performance)
          : null;

      agg.good += good;
      agg.scrap += scrap;

      const machineStops = plannedStops
        .filter((e) => (e.machine_id ? e.machine_id === rowAny.machine_id : e.line_id === lineId))
        .map((e) => ({ start: Date.parse(e.started_at), end: Date.parse(e.ended_at) }));
      const plannedOverlapSec = plannedSeconds(fromTs.getTime(), toTs.getTime(), plannedByLine[lineId] ?? [], machineStops);
      if (plannedOverlapSec <= 0) continue;

      const reportedRun = Number(rowAny.run_time_s ?? 0);
      const runTime = plannedByLine[lineId] || machineStops.length ? Math.min(reportedRun, plannedOverlapSec) : reportedRun;
      const availabilityLive =
        plannedOverlapSec > 0 ? runTime / plannedOverlapSec : null;

      if (availabilityLive !== null) {
        agg.wA += availabilityLive * plannedOverlapSec;
      }
      if (pVal !== null) {
        agg.wP += pVal * plannedOverlapSec;
      }
      if (qVal !== null) {
        agg.wQ += qVal * plannedOverlapSec;
      }
      agg.weight += plannedOverlapSec;

      // La línea cuenta una vez por turno, con la máquina de más tiempo planificado.
      const counted = agg.seenShifts.get(rowAny.shift_instance_id) ?? 0;
      if (plannedOverlapSec > counted) {
        agg.linePlanned += plannedOverlapSec - counted;
        agg.seenShifts.set(rowAny.shift_instance_id, plannedOverlapSec);
      }
    }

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
        plant_id: agg.plant_id,
        planned_runtime_sec: agg.linePlanned,
        availability,
        performance,
        quality,
        oee,
        units_total: totalUnits,
        units_good: agg.good,
        units_scrap: agg.scrap,
        units_rework: 0,
      });
    }

    rowsOut.sort((a, b) => a.line_code.localeCompare(b.line_code));

    return NextResponse.json({
      ok: true,
      now: nowIso,
        plant_name: plant.name,
        timezone: activeShift?.schedule_timezone ?? plant.timezone,
      active_shift: activeShift,
      window: {
        from: fromIso,
        to: toIso,
        elapsed_sec: elapsedSec,
        shift_total_sec: shiftTotalSec,
      },
      rows: rowsOut,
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

