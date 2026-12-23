// app/api/invitations/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { cookies } from "next/headers";
import { requireOrg } from "@/lib/auth/org-access";
import { isRole } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

const HOURS_48 = 48 * 60 * 60 * 1000;

async function userDb() {
  const cookieStore = await cookies();
  const client = createRouteHandlerClient({ cookies: () => cookieStore as any });
  return { client, db: (client as any).schema("liwa") };
}

// GET /api/invitations: miembros e invitaciones de la empresa (RLS decide qué se ve)
export async function GET() {
  const access = await requireOrg();
  if (access.ok === false) return access.response;
  const { orgId } = access;
  const { client, db } = await userDb();

  const [invitations, members, operators, admin] = await Promise.all([
    db.from("invitations")
      .select("id, org_id, email, role, status, created_at, accepted_at, expires_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false }),
    db.from("org_members")
      .select("user_id, org_id, email, role, status, joined_at")
      .eq("org_id", orgId)
      .order("joined_at", { ascending: false }),
    db.from("plant_members").select("user_id, plants!inner(org_id)")
      .eq("role", "operator")
      .eq("plants.org_id", orgId),
    (client as any).schema("liwa").rpc("is_admin_of", { p_org: orgId }),
  ]);

  const error = invitations.error || members.error || operators.error || admin.error;
  if (error) {
    console.error("[invitations] lectura:", error);
    return NextResponse.json({ error: "No se pudieron cargar los usuarios." }, { status: 500 });
  }

  const operatorIds = new Set((operators.data ?? []).map((o: any) => o.user_id));
  return NextResponse.json({
    can_manage: admin.data === true,
    invitations: invitations.data ?? [],
    members: (members.data ?? []).map((m: any) => ({
      ...m,
      role: m.role !== "admin" && operatorIds.has(m.user_id) ? "operario" : m.role,
    })),
  });
}

// POST /api/invitations: crea la invitación (48 h) o renueva la que ya estaba pendiente
export async function POST(req: NextRequest) {
  const access = await requireOrg();
  if (access.ok === false) return access.response;
  const { orgId } = access;

  const body = await req.json().catch(() => ({}));
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = body?.role;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !isRole(role)) {
    return NextResponse.json({ error: "Escribe un email válido y elige un rol." }, { status: 400 });
  }

  const { client, db } = await userDb();
  const [{ data: isAdmin }, { data: userData }] = await Promise.all([
    db.rpc("is_admin_of", { p_org: orgId }),
    client.auth.getUser(),
  ]);
  if (isAdmin !== true || !userData.user) {
    return NextResponse.json({ error: "Solo un administrador puede invitar." }, { status: 403 });
  }

  const { data: member } = await db.from("org_members").select("user_id")
    .eq("org_id", orgId).eq("email", email).eq("status", "active").limit(1).maybeSingle();
  if (member) {
    return NextResponse.json({ error: "Esa persona ya pertenece a la empresa." }, { status: 409 });
  }

  const values = { role, expires_at: new Date(Date.now() + HOURS_48).toISOString() };
  const renewed = await db.from("invitations").update(values)
    .eq("org_id", orgId).eq("email", email).eq("status", "pending").select("id").maybeSingle();
  const saved = renewed.data || renewed.error
    ? renewed
    : await db.from("invitations")
        .insert({ ...values, org_id: orgId, email, status: "pending", invited_by: userData.user.id })
        .select("id").single();

  if (saved.error) {
    console.error("[invitations] alta:", saved.error);
    return NextResponse.json({ error: "No se pudo crear la invitación." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, invitation: { id: saved.data.id } });
}
