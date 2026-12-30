// app/api/tablet/stops/[id]/route.ts
// Un toque apunta la causa (POST) y «Deshacer» la quita (DELETE). «Recordar» (PUT) enseña a LIWA
// que ese texto de la máquina es siempre esa causa, o lo olvida si se acaba de enseñar.
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { plainText, teachable } from "@/lib/machine-cause";

export const dynamic = "force-dynamic";
const UNDO_MS = 2 * 60 * 1000;
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

async function session() {
  const cookieStore = await cookies();
  const client = createRouteHandlerClient({ cookies: () => cookieStore as any });
  const { data: { user } } = await client.auth.getUser();
  const db = client.schema("liwa") as any;
  return { user, db, events: () => db.from("events") };
}

const COLUMNS = "id, plant_id, taxonomy_node_id, classified_at, notes, source, startup_gap, duration_s, is_planned";
type Stop = {
  id: string; plant_id: string; taxonomy_node_id: string; classified_at: string;
  notes: string | null; source: string | null; startup_gap: boolean; duration_s: number | null; is_planned: boolean;
};

/** Lo que LIWA recordaría con este paro ya apuntado y a cuántos pendientes más les pondría la causa, o null. */
async function rememberable(db: any, stop: Stop): Promise<{ said: string; others: number } | null> {
  const said = stop.is_planned ? null : teachable(stop);
  if (!said) return null;
  const key = plainText(said);
  const [rules, same] = await Promise.all([
    db.from("machine_cause_rules").select("id").eq("plant_id", stop.plant_id).eq("said_key", key).limit(1),
    db.from("events").select(COLUMNS).eq("plant_id", stop.plant_id).eq("status", "pending")
      .eq("startup_gap", false).eq("is_planned", false).neq("id", stop.id).limit(1000),
  ]);
  if (rules.error || same.error || rules.data.length) return null;
  const others = (same.data as Stop[]).filter((e) => plainText(teachable(e) ?? "") === key).length;
  return { said, others };
}

/**
 * Olvida lo que se enseñó con este paro y devuelve a pendientes los que se clasificaron con
 * ello: llevan la misma hora que la regla, porque se guardan a la vez.
 */
async function forget(db: any, userId: string, stop: Stop): Promise<boolean> {
  const said = teachable(stop);
  if (!said) return true;
  const { data: rule, error } = await db.from("machine_cause_rules").select("id, taught_at")
    .eq("plant_id", stop.plant_id).eq("said_key", plainText(said)).eq("taxonomy_node_id", stop.taxonomy_node_id)
    .eq("taught_by", userId).gte("taught_at", stop.classified_at).maybeSingle();
  if (error) return false;
  if (!rule) return true;
  const back = await db.from("events")
    .update({ taxonomy_node_id: null, status: "pending", classified_at: null, is_planned: false })
    .eq("plant_id", stop.plant_id).eq("status", "classified").eq("taxonomy_node_id", stop.taxonomy_node_id)
    .eq("classified_at", rule.taught_at).is("classified_by", null);
  if (back.error) return false;
  const gone = await db.from("machine_cause_rules").delete().eq("id", rule.id);
  return !gone.error;
}

/** El paro, si lo acaba de apuntar esta misma sesión. */
const justClassified = (db: any, userId: string, id: string) => db.from("events").select(COLUMNS)
  .eq("id", id).eq("status", "classified").eq("classified_by", userId)
  .gte("classified_at", new Date(Date.now() - UNDO_MS).toISOString()).maybeSingle();

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, db, events } = await session();
  if (!user) return fail("Inicia sesión.", 401);
  const { id } = await params;
  const cause = (await req.json().catch(() => null))?.taxonomy_node_id;
  if (typeof cause !== "string" || !cause) return fail("Falta la causa.", 400);

  // Solo si sigue pendiente: la tablet nunca pisa lo que ya ha clasificado otra persona.
  const { data, error } = await events()
    .update({
      taxonomy_node_id: cause, status: "classified",
      classified_by: user.id, classified_at: new Date().toISOString(),
    })
    .eq("id", id).eq("status", "pending").eq("is_planned", false).eq("startup_gap", false)
    .select(COLUMNS).maybeSingle();
  if (error) {
    console.error("[tablet] classify failed:", error.code, error.message);
    return fail("No se ha podido guardar.", 500);
  }
  if (data) return NextResponse.json({ ok: true, remember: await rememberable(db, data).catch(() => null) });
  const { data: seen } = await events().select("status").eq("id", id).maybeSingle();
  return seen?.status === "classified"
    ? fail("Este paro ya tiene causa.", 409)
    : fail("Este usuario no puede apuntar causas.", 403);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, db } = await session();
  if (!user) return fail("Inicia sesión.", 401);
  const { id } = await params;
  const on = (await req.json().catch(() => null))?.remember;
  if (typeof on !== "boolean") return fail("Faltan datos.", 400);

  const { data: stop } = await justClassified(db, user.id, id);
  if (!stop) return fail("Ya no se puede cambiar desde aquí.", 409);
  if (!on) return (await forget(db, user.id, stop)) ? NextResponse.json({ ok: true }) : fail("No se ha podido olvidar.", 500);

  const what = await rememberable(db, stop);
  if (!what) return fail("Esta causa no se puede recordar.", 409);
  const { error } = await db.rpc("teach_machine_cause", {
    p_plant_id: stop.plant_id, p_said: what.said, p_taxonomy_node_id: stop.taxonomy_node_id,
  });
  if (error) {
    console.error("[tablet] teach failed:", error.code, error.message);
    return fail("No se ha podido recordar.", 500);
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, db, events } = await session();
  if (!user) return fail("Inicia sesión.", 401);
  const { id } = await params;
  const { data: stop } = await justClassified(db, user.id, id);
  if (stop && !(await forget(db, user.id, stop))) return fail("No se ha podido deshacer.", 500);
  // Solo lo que acaba de apuntar esta misma sesión. La tablet solo pregunta por paros no planificados.
  const { data, error } = await events()
    .update({ taxonomy_node_id: null, status: "pending", classified_by: null, classified_at: null, is_planned: false })
    .eq("id", id).eq("status", "classified").eq("classified_by", user.id)
    .gte("classified_at", new Date(Date.now() - UNDO_MS).toISOString())
    .select("id").maybeSingle();
  if (error) {
    console.error("[tablet] undo failed:", error.code, error.message);
    return fail("No se ha podido deshacer.", 500);
  }
  return data ? NextResponse.json({ ok: true }) : fail("Ya no se puede deshacer desde aquí.", 409);
}
