// app/api/reporting/turno-resumen/route.ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseCalendarDate, plantDayRange } from "@/lib/plant-time";
import { finishedUnits, loadLineOutputs } from "@/lib/line-output";
import { loadOpenShifts } from "@/lib/open-shifts";
import { getReportPlant, ReportPlantError } from "@/lib/report-plant";
import { summarizeMachineShiftRows, type TurnoResumenRow, type TurnoResumenSummary } from "@/lib/machine-shift-report";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

  if (!url || !key) {
    throw new Error("Missing Supabase env vars for reporting turno-resumen");
  }

  return createClient(url, key, {
    auth: { persistSession: false },
    db: { schema: "liwa" },
  });
}

/* ===================== Tipos ===================== */

type TurnoResumenResponse = {
  ok: boolean;
  error?: string | null;
  filters?: {
    from: string;
    to: string;
    plantId: string | null;
    timezone: string;
    lineId: string | null;
  };
  rows?: TurnoResumenRow[];
  summary?: TurnoResumenSummary;
};

/* ================ Helpers internos ================ */

/* ======================= GET ======================= */

export async function GET(req: NextRequest) {
  const supabase = admin();

  try {
    const { searchParams } = new URL(req.url);

    // Filtros básicos
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const plantId = searchParams.get("plantId");
    const lineId = searchParams.get("lineId"); // aquí lineId = código (L1, L2…)

    let from: string;
    let to: string;

    try {
      from = parseCalendarDate(fromParam, "Desde");
      to = parseCalendarDate(toParam, "Hasta");
      if (to < from) throw new Error("Hasta debe ser igual o posterior a Desde.");
    } catch (e: any) {
      return NextResponse.json<TurnoResumenResponse>(
        { ok: false, error: e?.message ?? "Parámetros de fecha inválidos." },
        { status: 400 }
      );
    }

    const plant = await getReportPlant(plantId);
    let range: ReturnType<typeof plantDayRange>;
    try {
      range = plantDayRange(from, to, plant.timezone);
    } catch (e: any) {
      return NextResponse.json<TurnoResumenResponse>({ ok: false, error: e.message }, { status: 400 });
    }

    // Vista v2: tiempos físicos de máquinas y minutos de eventos registrados.
    const selectColumns = [
      "plant_id",
      "shift_instance_id",
      "line_code",
      "production_machine_count",
      "shift_start",
      "shift_end",
      "availability",
      "performance",
      "quality",
      "oee",
      "units_total",
      "units_good",
      "units_scrap",
      "planned_machine_sec",
      "run_machine_sec",
      "nonrun_machine_sec",
      "recorded_unplanned_machine_stop_sec",
      "recorded_unplanned_machine_event_count",
    ].join(", ");

    let query = supabase
      .from("v_reporting_shift_summary_v2")
      .select(selectColumns)
      .eq("org_id", plant.orgId)
      .eq("plant_id", plant.id)
      .gte("shift_start", range.fromIso)
      .lt("shift_start", range.toExclusiveIso)
      .order("shift_start", { ascending: false })
      .order("line_code", { ascending: true })
      .order("shift_instance_id", { ascending: true });

    if (lineId) {
      // lineId aquí representa el código de línea (L1, L2, etc.)
      query = query.eq("line_code", lineId);
    }

    const raw: any[] = [];
    // Pedimos páginas pequeñas; no sumamos un rango truncado a 1000 filas.
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await query.range(offset, offset + pageSize - 1);
      if (error) {
        console.error("[turno-resumen] Error Supabase:", error);
        return NextResponse.json<TurnoResumenResponse>(
          { ok: false, error: "No se pudo consultar el resumen de turnos." },
          { status: 500 }
        );
      }
      const page = data ?? [];
      raw.push(...page);
      if (page.length < pageSize) break;
    }

    // El turno en curso se mide con lo transcurrido, igual que en Live y Dashboard.
    const now = Date.now();
    const openRows = raw.filter((r) => Date.parse(r.shift_start) <= now && Date.parse(r.shift_end) > now);
    if (openRows.length) {
      const progress = await loadOpenShifts(supabase, plant.orgId, openRows.map((r) => ({
        shift_instance_id: r.shift_instance_id, starts_at: r.shift_start, ends_at: r.shift_end,
      })), now);
      const [{ data: machines, error: errMachines }, { data: lines, error: errLines }] = await Promise.all([
        supabase.from("v_oee_by_shift")
          .select("shift_instance_id, line_id, machine_id, run_time_s, performance, quality")
          .eq("org_id", plant.orgId)
          .in("shift_instance_id", [...new Set(openRows.map((r) => r.shift_instance_id))]),
        supabase.from("lines").select("id, code").eq("org_id", plant.orgId).eq("plant_id", plant.id),
      ]);
      if (errMachines) throw errMachines;
      if (errLines) throw errLines;
      const codeById = new Map((lines ?? []).map((l: any) => [l.id, l.code]));
      for (const r of openRows) {
        let planned = 0, run = 0, wP = 0, wQ = 0;
        for (const m of (machines ?? []) as any[]) {
          if (m.shift_instance_id !== r.shift_instance_id || codeById.get(m.line_id) !== r.line_code) continue;
          const p = progress(m);
          if (!p) continue;
          planned += p.planned;
          run += (p.availability ?? 0) * p.planned;
          wP += Number(m.performance ?? 0) * p.planned;
          wQ += Number(m.quality ?? 0) * p.planned;
        }
        r.planned_machine_sec = planned;
        r.run_machine_sec = run;
        r.nonrun_machine_sec = planned - run;
        r.availability = planned > 0 ? run / planned : null;
        r.performance = planned > 0 ? wP / planned : null;
        r.quality = planned > 0 ? wQ / planned : null;
        r.oee = planned > 0 ? r.availability * r.performance * r.quality : null;
      }
    }

    // Terminadas: buenas de la última máquina de cada línea, por turno.
    const [outputs, linesRes] = await Promise.all([
      loadLineOutputs(supabase, plant.orgId),
      supabase.from("lines").select("id, code").eq("org_id", plant.orgId).eq("plant_id", plant.id),
    ]);
    if (linesRes.error) throw linesRes.error;
    const lineByCode = new Map((linesRes.data ?? []).map((l: any) => [l.code as string, l.id as string]));
    const outputIds = [...outputs.values()].map((m) => m.id);
    const shiftIds = [...new Set(raw.map((r) => r.shift_instance_id as string))];
    const finished: any[] = [];
    // Por tandas: la lista de turnos viaja en la dirección y las respuestas se cortan a 1000 filas.
    for (let i = 0; outputIds.length && i < shiftIds.length; i += 40) {
      const { data, error } = await supabase.from("v_oee_by_shift")
        .select("shift_instance_id, line_id, machine_id, good_units")
        .eq("org_id", plant.orgId)
        .in("machine_id", outputIds)
        .in("shift_instance_id", shiftIds.slice(i, i + 40));
      if (error) throw error;
      finished.push(...(data ?? []));
    }
    const finishedOf = (r: any) => {
      const lineId = lineByCode.get(r.line_code);
      return lineId ? finishedUnits(finished, lineId, outputs.get(lineId), (id) => id === r.shift_instance_id) : null;
    };

    const rows: TurnoResumenRow[] = raw.map((r) => ({
      plant_id: r.plant_id,
      shift_instance_id: r.shift_instance_id,
      line_code: r.line_code,
      shift_start: r.shift_start,
      shift_end: r.shift_end,
      production_machine_count: Number(r.production_machine_count),
      availability: r.planned_machine_sec > 0 ? Number(r.availability ?? 0) : null,
      performance: r.planned_machine_sec > 0 ? Number(r.performance ?? 0) : null,
      quality: r.planned_machine_sec > 0 ? Number(r.quality ?? 0) : null,
      oee: r.planned_machine_sec > 0 ? Number(r.oee ?? 0) : null,
      units_finished: finishedOf(r),
      units_total: Number(r.units_total ?? 0),
      units_good: Number(r.units_good ?? 0),
      units_scrap: Number(r.units_scrap ?? 0),
      planned_machine_min: Number(r.planned_machine_sec) / 60,
      run_machine_min: Number(r.run_machine_sec) / 60,
      nonrun_machine_min: Number(r.nonrun_machine_sec) / 60,
      recorded_unplanned_machine_stop_min: Number(r.recorded_unplanned_machine_stop_sec) / 60,
      recorded_unplanned_machine_event_count: Number(r.recorded_unplanned_machine_event_count),
    }));
    const summary = summarizeMachineShiftRows(rows);

    return NextResponse.json<TurnoResumenResponse>(
      {
        ok: true,
        filters: {
          from,
          to,
          plantId: plant.id,
          timezone: plant.timezone,
          lineId: lineId || null,
        },
        rows,
        summary,
      },
      { status: 200 }
    );
  } catch (err: any) {
    if (err instanceof ReportPlantError) return NextResponse.json<TurnoResumenResponse>({ ok: false, error: err.message }, { status: err.status });
    console.error("[turno-resumen] Endpoint error:", err);
    return NextResponse.json<TurnoResumenResponse>(
      {
        ok: false,
        error: err?.message || "Unexpected error in turno-resumen",
      },
      { status: 500 }
    );
  }
}
