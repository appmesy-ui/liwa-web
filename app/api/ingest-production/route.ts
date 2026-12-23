// app/api/ingest-production/route.ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

type IngestPayload = {
  org_id: string;
  plant_id: string;
  machine_code: string;
  window_start: string;
  window_end: string;
  status?: string;
  good_units_inc?: number;
  scrap_units_inc?: number;
};

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Missing Supabase env vars for ingest-production");
  }

  return createClient(url, key, {
    auth: { persistSession: false },
    db: { schema: "liwa" },
  });
}

export async function POST(req: NextRequest) {
  const supabase = admin();

  try {
    const body = (await req.json()) as IngestPayload | IngestPayload[];
    const items: IngestPayload[] = Array.isArray(body) ? body : [body];

    const results: any[] = [];

    for (const item of items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        results.push({ ok: false, error: "Invalid item" });
        continue;
      }
      const {
        org_id,
        plant_id,
        machine_code,
        window_start,
        window_end,
        status = "run",
        good_units_inc = 0,
        scrap_units_inc = 0,
      } = item;

      if (!org_id || !plant_id || !machine_code || !window_start || !window_end) {
        results.push({ ok: false, error: "Missing required fields", machine_code });
        continue;
      }

      if (typeof status !== "string" || !status.trim() ||
          ![good_units_inc, scrap_units_inc].every((n) => Number.isInteger(n) && n >= 0 && n <= 2147483647)) {
        results.push({ ok: false, error: "Invalid status or unit increments", machine_code });
        continue;
      }

      const start = new Date(window_start);
      const end = new Date(window_end);

      if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        results.push({ ok: false, error: "Invalid window_start/window_end", machine_code });
        continue;
      }

      const durationSecRaw = (end.getTime() - start.getTime()) / 1000;

      if (!Number.isFinite(durationSecRaw) || durationSecRaw <= 0) {
        results.push({ ok: false, error: "Non-positive duration", machine_code });
        continue;
      }

      const durSec = durationSecRaw;
      const startIso = start.toISOString();
      const endIso = end.toISOString();

      const { data: machines, error: errMach } = await supabase
        .from("machines")
        .select("id, line_id, ideal_cycle_s")
        .eq("org_id", org_id)
        .eq("plant_id", plant_id)
        .eq("code", machine_code)
        .limit(1);

      if (errMach) {
        results.push({ ok: false, error: "Error loading machine", machine_code });
        continue;
      }

      if (!machines || machines.length === 0) {
        results.push({ ok: false, error: "Machine not found", machine_code });
        continue;
      }

      const machine = machines[0];
      let shiftId: string | null = null;

      const { data: shiftsPlant, error: errShiftPlant } = await supabase
        .from("v_shift_instances_resolved")
        .select("shift_instance_id, starts_at, ends_at")
        .eq("plant_id", plant_id)
        .lte("starts_at", startIso)
        .gt("ends_at", startIso)
        .order("starts_at", { ascending: true })
        .limit(1);

      if (errShiftPlant) {
        results.push({ ok: false, error: "Error loading shift", machine_code });
        continue;
      }

      const shiftRow =
        shiftsPlant && shiftsPlant.length > 0 ? shiftsPlant[0] : null;
      shiftId = shiftRow ? (shiftRow.shift_instance_id as string) : null;

      if (!shiftId) {
        results.push({ ok: false, error: "No shift for production window", machine_code });
        continue;
      }

      const row = {
        org_id,
        plant_id,
        shift_instance_id: shiftId,
        line_id: machine.line_id,
        machine_id: machine.id,
        ts_start: startIso,
        ts_end: endIso,
        good_units: good_units_inc,
        scrap_units: scrap_units_inc,
        planned_time_s: Math.round(durSec),
        run_time_s: status.toLowerCase() === "run" ? Math.round(durSec) : 0,
        ideal_cycle_s: machine.ideal_cycle_s,
        notes: "ingested from Gateway",
      };

      // A database unique key protects concurrent retries, not just sequential ones.
      // Never update counts on conflict: increments belong to the original window.
      const { data: insertedRows, error: errIns } = await supabase.from("production")
        .upsert(row, {
          onConflict: "org_id,plant_id,machine_id,ts_start,ts_end",
          ignoreDuplicates: true,
        })
        .select("id");
      if (errIns) {
        results.push({ ok: false, error: "Error saving production", machine_code });
        console.warn("[ingest-production] write failed:", errIns.code);
        continue;
      }

      if (!insertedRows?.length) {
        const { data: existing, error: errExisting } = await supabase.from("production")
          .select("shift_instance_id,good_units,scrap_units,planned_time_s,run_time_s")
          .eq("org_id", org_id)
          .eq("plant_id", plant_id)
          .eq("machine_id", machine.id)
          .eq("ts_start", startIso)
          .eq("ts_end", endIso)
          .maybeSingle();
        if (errExisting || !existing) {
          results.push({ ok: false, error: "Unable to verify existing production", machine_code });
          continue;
        }
        const sameCounts = existing.good_units === row.good_units &&
          existing.scrap_units === row.scrap_units &&
          existing.planned_time_s === row.planned_time_s &&
          existing.run_time_s === row.run_time_s;
        if (!sameCounts) {
          results.push({ ok: false, conflict: true, error: "Window already recorded with different values", machine_code });
          continue;
        }
        results.push({ ok: true, duplicate: true, inserted: false, machine_code, shift_instance_id: existing.shift_instance_id, dur_sec: durSec });
        continue;
      }

      // ── Gap fill (nivel línea) ────────────────────────────────────────────
      // Si ninguna máquina de la línea ha producido desde el inicio del turno
      // creamos UN SOLO evento pendiente a nivel de línea (sin machine_id)
      // para que el operario clasifique ese tiempo desde la app.
      if (shiftId && shiftRow && machine.line_id) {
        const shiftStart = new Date(shiftRow.starts_at as string);
        const gapSec = (start.getTime() - shiftStart.getTime()) / 1000;

        if (gapSec > 60) {
          // ¿Ya hay producción previa en esta LÍNEA en este turno?
          const { data: priorProd } = await supabase
            .from("production")
            .select("id")
            .eq("line_id", machine.line_id)
            .eq("shift_instance_id", shiftId)
            .lt("ts_start", startIso)
            .limit(1);

          const hasNoPriorProduction = !priorProd || priorProd.length === 0;

          if (hasNoPriorProduction) {
            // ¿Ya existe un gap_fill para esta LÍNEA en este turno?
            const { data: existingGap } = await supabase
              .from("events")
              .select("id")
              .eq("line_id", machine.line_id)
              .eq("shift_instance_id", shiftId)
              .eq("source", "gap_fill")
              .limit(1);

            const noGapYet = !existingGap || existingGap.length === 0;

            if (noGapYet) {
              const gapEvent: any = {
                org_id,
                plant_id,
                shift_instance_id: shiftId,
                line_id: machine.line_id,
                machine_id: null,             // evento de línea, sin máquina
                started_at: shiftRow.starts_at,
                ended_at: startIso,
                is_planned: false,
                status: "pending",
                source: "gap_fill",
                notes: "Sin producción desde inicio de turno",
              };
              const { error: gapErr } = await supabase
                .from("events")
                .insert(gapEvent);
              if (gapErr) {
                console.warn(
                  "[ingest-production] gap_fill insert failed:",
                  gapErr.message
                );
              }
            }
          }
        }
      }
      // ── Fin gap fill ──────────────────────────────────────────────────────

      results.push({ ok: true, duplicate: false, inserted: true, machine_code, shift_instance_id: shiftId, dur_sec: durSec });
    }

    const inserted = results.filter((r) => r.inserted === true).length;
    const duplicates = results.filter((r) => r.duplicate === true).length;
    const conflicts = results.filter((r) => r.conflict === true).length;

    return NextResponse.json(
      { ok: inserted + duplicates > 0, inserted, duplicates, conflicts, details: results },
      { headers: corsHeaders }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Unexpected ingest error" },
      { status: 500, headers: corsHeaders }
    );
  }
}
