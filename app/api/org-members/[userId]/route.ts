// app/api/org-members/[userId]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { cookies } from "next/headers";
import { requireOrg } from "@/lib/auth/org-access";
import { isRole } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

// PATCH /api/org-members/:userId  body: { role?, status? }
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const access = await requireOrg();
  if (access.ok === false) return access.response;
  const { orgId } = access;
  const { userId } = await params;
  const { role, status } = await req.json().catch(() => ({}));

  if ((role === undefined && status === undefined) ||
      (role !== undefined && !isRole(role)) ||
      (status !== undefined && status !== "active" && status !== "disabled")) {
    return NextResponse.json({ error: "Rol o estado no válido." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const supabase = createRouteHandlerClient({ cookies: () => cookieStore as any });
  const db = (supabase as any).schema("liwa");
  const fail = (error: any) => {
    // P0001: aviso escrito en la base para la persona (p. ej. último administrador).
    if (error.code === "P0001") return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[org-members] cambio:", error);
    return NextResponse.json({ error: "No se pudo guardar el cambio." }, { status: 500 });
  };

  const update: Record<string, string> = {};
  if (role) update.role = role === "admin" ? "admin" : "viewer";
  if (status) update.status = status;

  // RLS: solo un administrador de la empresa puede modificar a sus miembros.
  const { data, error } = await db.from("org_members").update(update)
    .eq("org_id", orgId).eq("user_id", userId).select("user_id").maybeSingle();
  if (error) return fail(error);
  if (!data) return NextResponse.json({ error: "Solo un administrador puede cambiarlo." }, { status: 403 });

  if (role) {
    const { data: plants, error: plantsError } = await db.from("plants").select("id").eq("org_id", orgId);
    if (plantsError) return fail(plantsError);
    const plantIds = (plants ?? []).map((p: any) => p.id);
    const { error: roleError } = role === "operario"
      ? await db.from("plant_members").upsert(
          plantIds.map((plant_id: string) => ({ plant_id, user_id: userId, role: "operator" })),
          { onConflict: "plant_id,user_id", ignoreDuplicates: true })
      : await db.from("plant_members").delete()
          .in("plant_id", plantIds).eq("user_id", userId).eq("role", "operator");
    if (roleError) return fail(roleError);
  }

  return NextResponse.json({ ok: true });
}
