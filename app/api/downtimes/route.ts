// app/api/downtimes/route.ts
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { splitNote } from "@/lib/pending";

export const dynamic = "force-dynamic";

function toInt(v: string | null, def = 0) {
  const n = Number(v ?? "");
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

export async function GET(req: NextRequest) {
  const cookieStore = await cookies();
  const supabase = createRouteHandlerClient({ cookies: () => cookieStore as any });

  const url    = new URL(req.url);
  const from   = url.searchParams.get("from");
  const to     = url.searchParams.get("to");
  const state  = url.searchParams.get("state"); // "pending" | "classified" | undefined
  const line   = url.searchParams.get("line")?.trim(); // código de línea
  const planned = url.searchParams.get("planned"); // "false" = solo no planificados
  const limit  = Math.min(Math.max(toInt(url.searchParams.get("limit"), 100), 1), 2000);
  const offset = Math.max(toInt(url.searchParams.get("offset"), 0), 0);

  let lineIds: string[] | null = null;

  const applyFilters = (q: any) => {
    if (lineIds) q = q.in("line_id", lineIds);
    if (planned === "false") q = q.eq("is_planned", false);
    if (from) q = q.gte("started_at", from);
    if (to)   q = q.lte("started_at", to);

    // Ahora filtramos por la columna status de la vista
    if (state === "pending")    q = q.eq("status", "pending");
    if (state === "classified") q = q.eq("status", "classified");

    return q;
  };

  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
    if (line) {
      const { data: found, error: lineErr } = await supabase.schema("liwa").from("lines").select("id, code");
      if (lineErr) throw lineErr;
      lineIds = (found ?? []).filter((l: any) => String(l.code ?? "").toUpperCase() === line.toUpperCase()).map((l: any) => l.id);
    }
    // Count and read from the RLS-protected events table.
    // 1) COUNT
    let countQ = supabase
      .schema("liwa")
      .from("events")
      .select("id", { count: "exact", head: true });
    countQ = applyFilters(countQ);
    const { error: countErr, count: totalCount } = await countQ;
    if (countErr) throw countErr;

    // 2) ROWS base
    let rowsQ = supabase
      .schema("liwa")
      .from("events")
      .select(
        `
        id,
        started_at,
        ended_at,
        duration_s,
        line_id,
        machine_id,
        plant_id,
        startup_gap,
        status,
        classified_at,
        source,
        notes
      `
      )
      .order("started_at", { ascending: false })
      .range(offset, offset + limit - 1);
    rowsQ = applyFilters(rowsQ);

    const { data, error } = await rowsQ;
    if (error) throw error;

    const ids = (data ?? []).map((r: any) => r.id);

    // Labels from the existing view, restricted to IDs already visible under RLS.
    const reasonById: Record<string, { level2: string | null; level3: string | null }> = {};
    if (ids.length > 0) {
      for (let i=0; i<ids.length; i+=100) {
        const { data: labels, error: labelErr } = await supabase.schema("liwa")
          .from("v_events_ui").select("id,level2,level3").in("id",ids.slice(i,i+100));
        if (labelErr) throw labelErr;
        for (const r of labels ?? []) reasonById[r.id] = r;
      }
    }

    const timezoneByPlant: Record<string, string | null> = {};
    const plantIds = Array.from(new Set((data ?? []).map((r: any) => r.plant_id).filter(Boolean)));
    if (plantIds.length) {
      const { data: plants, error: plantErr } = await supabase.schema("liwa").from("plants")
        .select("id,timezone").in("id",plantIds);
      if (plantErr) throw plantErr;
      for (const p of plants ?? []) timezoneByPlant[p.id] = p.timezone;
    }

    // 4) Labels (línea/ máquina)
    let lineCodeById: Record<string, string | null> = {};
    let machineCodeById: Record<string, string | null> = {};
    const machineNameById: Record<string, string | null> = {};
    if ((data?.length ?? 0) > 0) {
      const lineIds = Array.from(new Set((data ?? []).map((r: any) => r.line_id).filter(Boolean)));
      const machIds = Array.from(new Set((data ?? []).map((r: any) => r.machine_id).filter(Boolean)));

      if (lineIds.length > 0) {
        const { data: lineRows, error: lineErr } = await supabase
          .schema("liwa")
          .from("lines")
          .select("id, code, name")
          .in("id", lineIds);
        if (lineErr) throw lineErr;
        for (const r of lineRows ?? []) {
          lineCodeById[(r as any).id] = (r as any).code ?? (r as any).name ?? null;
        }
      }

      if (machIds.length > 0) {
        const { data: machRows, error: machErr } = await supabase
          .schema("liwa")
          .from("machines")
          .select("id, code, name")
          .in("id", machIds);
        if (machErr) throw machErr;
        for (const r of machRows ?? []) {
          machineCodeById[(r as any).id] = (r as any).code ?? (r as any).name ?? null;
          machineNameById[(r as any).id] = (r as any).name ?? (r as any).code ?? null;
        }
      }
    }

    // 5) Map final (prioriza events.status)
    const rows = (data ?? []).map((r: any) => {
      return {
        id: r.id,
        started_at: r.started_at,
        ended_at: r.ended_at,
        duration_s: r.duration_s,
        line_id: r.line_id ?? null,
        machine_id: r.machine_id ?? null,
        line_code: r.line_id ? (lineCodeById[r.line_id] ?? null) : null,
        machine_code: r.machine_id ? (machineCodeById[r.machine_id] ?? null) : null,
        machine_name: r.machine_id ? (machineNameById[r.machine_id] ?? null) : null,
        said: splitNote(r).said,
        startup_gap: r.startup_gap === true,
        plant_timezone: timezoneByPlant[r.plant_id] ?? null,
        n2_name: reasonById[r.id]?.level2 ?? null,
        n3_name: reasonById[r.id]?.level3 ?? null,
        state: r.status === "classified" || r.status === "pending" ? r.status : null,
        classified_at: r.classified_at ?? null,
      };
    });

    return NextResponse.json({
      ok: true,
      source: "liwa.events (RLS) + labels",
      total_count: totalCount ?? 0,
      limit,
      offset,
      rows,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Error" },
      { status: 400 }
    );
  }
}

