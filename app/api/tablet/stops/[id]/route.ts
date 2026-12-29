// app/api/tablet/stops/[id]/route.ts
// Un toque apunta la causa (POST) y «Deshacer» la quita (DELETE).
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";

export const dynamic = "force-dynamic";
const UNDO_MS = 2 * 60 * 1000;
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

async function session() {
  const cookieStore = await cookies();
  const client = createRouteHandlerClient({ cookies: () => cookieStore as any });
  const { data: { user } } = await client.auth.getUser();
  return { user, events: () => (client.schema("liwa") as any).from("events") };
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, events } = await session();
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
    .select("id").maybeSingle();
  if (error) {
    console.error("[tablet] classify failed:", error.code, error.message);
    return fail("No se ha podido guardar.", 500);
  }
  if (data) return NextResponse.json({ ok: true });
  const { data: seen } = await events().select("status").eq("id", id).maybeSingle();
  return seen?.status === "classified"
    ? fail("Este paro ya tiene causa.", 409)
    : fail("Este usuario no puede apuntar causas.", 403);
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, events } = await session();
  if (!user) return fail("Inicia sesión.", 401);
  const { id } = await params;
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
