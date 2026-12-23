// lib/auth/org-access.ts
// Control de acceso de las rutas API que usan la service role key.
// La service role ignora RLS, así que cada ruta debe filtrar por la org que
// devuelven estas funciones, nunca por el org_id que mande el cliente.
import { createHash, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";

type Denied = { ok: false; response: NextResponse };

function denied(status: number, error: string): Denied {
  return {
    ok: false,
    response: NextResponse.json({ ok: false, error }, { status }),
  };
}

async function activeOrgIds(): Promise<{ ok: true; orgIds: string[] } | Denied> {
  const cookieStore = await cookies();
  const supabase = createRouteHandlerClient({ cookies: () => cookieStore as any });

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) return denied(401, "No autorizado: inicia sesión.");

  const { data, error } = await (supabase as any)
    .schema("liwa")
    .from("org_members")
    .select("org_id, status")
    .eq("user_id", user.id)
    .order("org_id", { ascending: true });

  if (error) {
    console.error("[org-access] Error leyendo org_members:", error);
    return denied(500, "No se pudo comprobar tu organización.");
  }

  const orgIds = ((data ?? []) as { org_id: string; status: string | null }[])
    .filter((m) => m.status === "active")
    .map((m) => m.org_id);

  if (orgIds.length === 0) {
    return denied(403, "Tu usuario no pertenece a ninguna organización activa.");
  }
  return { ok: true, orgIds };
}

/** Exige sesión y devuelve la org del usuario (o la pedida, si es miembro). */
export async function requireOrg(
  requestedOrgId?: string | null
): Promise<{ ok: true; orgId: string } | Denied> {
  const access = await activeOrgIds();
  if (access.ok === false) return access;

  if (requestedOrgId && !access.orgIds.includes(requestedOrgId)) {
    return denied(403, "No tienes acceso a esa organización.");
  }
  return { ok: true, orgId: requestedOrgId || access.orgIds[0] };
}

/** Como requireOrg, pero solo para quien configura: administrador o responsable de planta. */
export async function requireOrgManager(
  requestedOrgId?: string | null
): Promise<{ ok: true; orgId: string } | Denied> {
  const access = await requireOrg(requestedOrgId);
  if (access.ok === false) return access;

  const cookieStore = await cookies();
  const db = (createRouteHandlerClient({ cookies: () => cookieStore as any }) as any).schema("liwa");
  const { data: isAdmin, error } = await db.rpc("is_admin_of", { p_org: access.orgId });
  if (error) {
    console.error("[org-access] Error comprobando el rol:", error);
    return denied(500, "No se pudieron comprobar tus permisos.");
  }
  if (isAdmin === true) return access;

  const { data: plants } = await db.from("plants").select("id").eq("org_id", access.orgId);
  for (const plant of (plants ?? []) as { id: string }[]) {
    const { data } = await db.rpc("has_plant_role", { p_plant: plant.id, roles: ["plant_manager"] });
    if (data === true) return access;
  }
  return denied(403, "Solo un administrador o responsable de planta puede cambiar esto.");
}

function sameSecret(a: string, b: string) {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * Acceso para gateways (Node-RED, simulador): token por organización o sesión.
 * LIWA_INGEST_TOKENS es un JSON { "<org_id>": "<token>" } y el gateway envía
 * "Authorization: Bearer <token>". Cada token solo sirve para su organización.
 */
export async function requireIngestOrgs(
  req: NextRequest
): Promise<{ ok: true; orgIds: string[] } | Denied> {
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return activeOrgIds();

  const token = header.slice(7).trim();
  let tokens: Record<string, unknown>;
  try {
    tokens = JSON.parse(process.env.LIWA_INGEST_TOKENS || "{}");
  } catch {
    console.error("[org-access] LIWA_INGEST_TOKENS no es un JSON válido");
    return denied(500, "Configuración de tokens de ingesta inválida.");
  }

  const orgIds = Object.entries(tokens)
    .filter(([, t]) => typeof t === "string" && t.length >= 24 && sameSecret(t, token))
    .map(([orgId]) => orgId);

  return orgIds.length ? { ok: true, orgIds } : denied(401, "Token de ingesta no válido.");
}
