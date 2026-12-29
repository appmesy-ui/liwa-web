// app/api/events/ingest/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireIngestOrgs } from "@/lib/auth/org-access";
import { pickShift } from "@/lib/shifts";
import type { ShiftWithLines } from "@/lib/shifts";
import { machineCause } from "@/lib/machine-cause";
import type { CauseNode, CauseRule } from "@/lib/machine-cause";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

type EventIngestPayload = {
  org_id: string;
  plant_id: string;
  machine_code: string;
  started_at: string;
  ended_at: string;
  is_planned?: boolean;
  status?: string;
  source?: string;
  notes?: string;
};

function getAdmin() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error("Missing Supabase env vars for events/ingest");
  }

  return createClient(url, serviceKey, {
    auth: { persistSession: false },
    db: { schema: "liwa" },
  });
}

export async function POST(req: NextRequest) {
  const access = await requireIngestOrgs(req);
  if (access.ok === false) return access.response;

  const supabase = getAdmin();

  try {
    const body = (await req.json()) as EventIngestPayload | EventIngestPayload[];
    const items: EventIngestPayload[] = Array.isArray(body) ? body : [body];

    const results: any[] = [];

    // Causas de cada empresa, leídas una sola vez por envío.
    const causes = new Map<string, Promise<{ nodes: CauseNode[]; rules: CauseRule[] }>>();
    const causesOf = (orgId: string) => {
      let known = causes.get(orgId);
      if (!known) {
        known = (async () => {
          const [tree, taught] = await Promise.all([
            supabase.from("taxonomy_nodes")
              .select("id, parent_id, name, plant_id, is_active, is_planned, requires_detail").eq("org_id", orgId),
            supabase.from("machine_cause_rules").select("plant_id, said_key, taxonomy_node_id").eq("org_id", orgId),
          ]);
          // Sin causas el paro entra pendiente: mejor eso que perderlo.
          const error = tree.error ?? taught.error;
          if (error) console.warn("[events/ingest] causes failed:", error.code);
          return { nodes: (tree.data ?? []) as CauseNode[], rules: (taught.data ?? []) as CauseRule[] };
        })();
        causes.set(orgId, known);
      }
      return known;
    };

    for (const item of items) {
      const {
        org_id,
        plant_id,
        machine_code,
        started_at,
        ended_at,
        is_planned = false,
        status = "pending",
        source = "auto",
        notes,
      } = item;

      if (!org_id || !plant_id || !machine_code || !started_at || !ended_at) {
        results.push({ ok: false, error: "Missing required fields", machine_code });
        continue;
      }

      if (!access.orgIds.includes(org_id)) {
        results.push({ ok: false, error: "Sin acceso a esa organización", machine_code });
        continue;
      }

      const start = new Date(started_at);
      const end = new Date(ended_at);

      if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        results.push({ ok: false, error: "Invalid started_at/ended_at", machine_code });
        continue;
      }

      const durationSecRaw = (end.getTime() - start.getTime()) / 1000;

      if (!Number.isFinite(durationSecRaw) || durationSecRaw <= 0) {
        results.push({ ok: false, error: "Non-positive duration", machine_code });
        continue;
      }

      const startIso = start.toISOString();
      const endIso = end.toISOString();

      const { data: machines, error: errMach } = await supabase
        .from("machines")
        .select("id, line_id")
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
      const { data: shifts, error: errShift } = await supabase
        .from("shift_instances")
        .select("shift_instance_id:id, shift_instance_lines(line_id)")
        .eq("org_id", org_id)
        .eq("plant_id", plant_id)
        .lte("starts_at", startIso)
        .gt("ends_at", startIso)
        .order("starts_at", { ascending: true });
      if (errShift) {
        results.push({ ok: false, error: "Error loading shift", machine_code });
        continue;
      }
      const shiftId =
        pickShift((shifts ?? []) as ShiftWithLines[], machine.line_id)?.shift_instance_id ?? null;

      const known = status === "pending" && notes ? await causesOf(org_id) : null;
      const cause = known
        ? machineCause(known.nodes, plant_id, { notes, is_planned, seconds: durationSecRaw }, known.rules)
        : null;

      const row: any = {
        org_id,
        plant_id,
        shift_instance_id: shiftId,
        line_id: machine.line_id,
        machine_id: machine.id,
        started_at: startIso,
        ended_at: endIso,
        is_planned,
        status: cause ? "classified" : status,
        taxonomy_node_id: cause,
        source,
        notes: notes ?? "ingested from Gateway",
      };

      const { error: errIns } = await supabase.from("events").insert(row);

      // 23505: la base ya tiene un paro de esa máquina con ese inicio (reenvío del
      // gateway). Idéntico: se confirma sin duplicar. Distinto: se avisa y no se pisa.
      if (errIns?.code === "23505") {
        const { data: existing, error: errExisting } = await supabase
          .from("events")
          .select("ended_at, is_planned, shift_instance_id")
          .eq("org_id", org_id)
          .eq("plant_id", plant_id)
          .eq("machine_id", machine.id)
          .eq("started_at", startIso)
          .in("source", ["auto", "api"])
          .eq("startup_gap", false)
          .maybeSingle();
        if (errExisting || !existing) {
          results.push({ ok: false, error: "Unable to verify existing event", machine_code });
        } else if (
          existing.is_planned === is_planned &&
          existing.ended_at && new Date(existing.ended_at).getTime() === end.getTime()
        ) {
          results.push({ ok: true, duplicate: true, inserted: false, machine_code, shift_instance_id: existing.shift_instance_id });
        } else {
          results.push({ ok: false, conflict: true, error: "Event already recorded with different values", machine_code });
        }
        continue;
      }

      if (errIns) {
        results.push({ ok: false, error: errIns.message, machine_code });
        continue;
      }

      results.push({ ok: true, duplicate: false, inserted: true, machine_code, shift_instance_id: shiftId });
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
      { ok: false, error: err?.message || "Unexpected error" },
      { status: 500, headers: corsHeaders }
    );
  }
}
