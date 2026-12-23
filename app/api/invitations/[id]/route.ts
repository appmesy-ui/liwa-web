// app/api/invitations/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { requireOrg } from "@/lib/auth/org-access";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const notFound = () => NextResponse.json({ error: "Invitación no encontrada." }, { status: 404 });

/**
 * Vista previa para la persona invitada, que todavía no pertenece a la empresa.
 * El id aleatorio del enlace es la llave: se busca solo esa invitación y se
 * devuelve lo mínimo para reconocerla.
 */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!UUID.test(id)) return notFound();

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
  const { data, error } = await (admin as any).schema("liwa").from("invitations")
    .select("id, email, role, status, expires_at, orgs(name)")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("[invitations] vista previa:", error);
    return NextResponse.json({ error: "No se pudo cargar la invitación." }, { status: 500 });
  }
  if (!data) return notFound();

  const { orgs, ...invitation } = data;
  return NextResponse.json({ data: { ...invitation, org_name: orgs?.name ?? null } });
}

// PATCH /api/invitations/:id  body: { status: "cancelled" }
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const access = await requireOrg();
  if (access.ok === false) return access.response;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  if (!UUID.test(id) || body?.status !== "cancelled") {
    return NextResponse.json({ error: "Solo se puede cancelar una invitación." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const client = createRouteHandlerClient({ cookies: () => cookieStore as any });
  // RLS: solo un administrador de la empresa puede modificarla.
  const { data, error } = await (client as any).schema("liwa").from("invitations")
    .update({ status: "cancelled" })
    .eq("id", id).eq("org_id", access.orgId).eq("status", "pending")
    .select("id").maybeSingle();

  if (error) {
    console.error("[invitations] cancelar:", error);
    return NextResponse.json({ error: "No se pudo cancelar la invitación." }, { status: 500 });
  }
  return data ? NextResponse.json({ ok: true }) : notFound();
}
