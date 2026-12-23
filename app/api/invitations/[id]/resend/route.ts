// app/api/invitations/[id]/resend/route.ts
import { NextResponse } from "next/server";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { cookies } from "next/headers";
import { requireOrg } from "@/lib/auth/org-access";

export const dynamic = "force-dynamic";

// POST /api/invitations/:id/resend: da 48 h más a una invitación pendiente
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const access = await requireOrg();
  if (access.ok === false) return access.response;
  const { id } = await params;
  const cookieStore = await cookies();
  const supabase = createRouteHandlerClient({ cookies: () => cookieStore as any });

  // RLS: solo un administrador de la empresa puede modificarla.
  const { data, error } = await (supabase as any).schema("liwa").from("invitations")
    .update({ expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString() })
    .eq("id", id).eq("org_id", access.orgId).eq("status", "pending")
    .select("id").maybeSingle();

  if (error) {
    console.error("[invitations] renovar:", error);
    return NextResponse.json({ error: "No se pudo renovar la invitación." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "Invitación no encontrada." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
