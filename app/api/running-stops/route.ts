// app/api/running-stops/route.ts
// Las máquinas que ve el usuario y cuáles están paradas ahora. Todo con su sesión y sus permisos.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { runningStops } from "@/lib/running-stops";
import type { PlantMachine } from "@/lib/running-stops";

export const dynamic = "force-dynamic";

const WINDOW = "ts_start, ts_end, run_time_s, good_units, scrap_units";
const DAY_MS = 24 * 60 * 60 * 1000;

export async function GET() {
  try {
    const cookieStore = await cookies();
    const client = createRouteHandlerClient({ cookies: () => cookieStore as any });
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return NextResponse.json({ ok: false, error: "Inicia sesión." }, { status: 401 });
    const db = client.schema("liwa") as any;
    const read = async (query: any) => {
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    };

    const now = new Date();
    const nowIso = now.toISOString();
    const dayAgo = new Date(now.getTime() - DAY_MS).toISOString();
    const [machines, lines, plants, shifts] = await Promise.all([
      read(db.from("machines")
        .select(`id, code, name, plant_id, line_id, latest:production(${WINDOW}), running:production(${WINDOW})`)
        .not("is_active", "is", false)
        .gte("latest.ts_start", dayAgo).gte("running.ts_start", dayAgo).gt("running.run_time_s", 0)
        .order("ts_start", { referencedTable: "latest", ascending: false }).limit(1, { referencedTable: "latest" })
        .order("ts_start", { referencedTable: "running", ascending: false }).limit(1, { referencedTable: "running" })
        .order("name")),
      read(db.from("lines").select("id, code")),
      read(db.from("plants").select("id, timezone")),
      read(db.from("shift_instances")
        .select("shift_instance_id:id, plant_id, starts_at, shift_instance_lines(line_id)")
        .lte("starts_at", nowIso).gt("ends_at", nowIso).order("starts_at")),
    ]);
    const quiet = (machines as PlantMachine[]).filter((m) => m.latest[0]?.run_time_s === 0);
    const ended = quiet.length
      ? await read(db.from("events").select("machine_id, ended_at").in("machine_id", quiet.map((m) => m.id))
        .gte("ended_at", quiet.map((m) => m.latest[0].ts_end).sort()[0]))
      : [];

    const lineCode = new Map(lines.map((l: any) => [l.id, l.code]));
    const zone = new Map(plants.map((p: any) => [p.id, p.timezone]));
    return NextResponse.json({
      ok: true,
      machines: (machines as PlantMachine[]).map((m) => ({
        id: m.id, code: m.code, name: m.name ?? m.code ?? "—",
        line_code: (m.line_id && lineCode.get(m.line_id)) ?? null, timezone: zone.get(m.plant_id) ?? null,
      })),
      stops: runningStops(now.getTime(), machines, shifts, ended),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (err: any) {
    console.error("[running-stops] read failed:", err?.code, err?.message);
    return NextResponse.json({ ok: false, error: "No se han podido leer las máquinas." }, { status: 500 });
  }
}
