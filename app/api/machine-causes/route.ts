// app/api/machine-causes/route.ts
// Lo que LIWA ha aprendido: qué causa es cada texto que manda una máquina.
// Va con la sesión del usuario, así que la base decide qué ve y qué puede cambiar.
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { finalCauses } from "@/lib/machine-cause";
import type { CauseNode } from "@/lib/machine-cause";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

async function session() {
  const cookieStore = await cookies();
  const client = createRouteHandlerClient({ cookies: () => cookieStore as any });
  const { data: { user } } = await client.auth.getUser();
  return user ? ((client as any).schema("liwa") as any) : null;
}

type Rule = { id: string; org_id: string; plant_id: string; said: string; taxonomy_node_id: string };

export async function GET() {
  const db = await session();
  if (!db) return fail("No autorizado", 401);
  const { data: rules, error } = await db.from("machine_cause_rules")
    .select("id, org_id, plant_id, said, taxonomy_node_id").order("said").limit(1000);
  if (error) {
    console.error("GET /api/machine-causes", error.code, error.message);
    return fail("No se ha podido leer lo aprendido.", 500);
  }
  const list = (rules ?? []) as Rule[];
  if (!list.length) return NextResponse.json({ ok: true, rules: [] });

  const orgs = [...new Set(list.map((r) => r.org_id))];
  const plantIds = [...new Set(list.map((r) => r.plant_id))];
  const [tree, plants] = await Promise.all([
    db.from("taxonomy_nodes").select("id, org_id, parent_id, name, plant_id, is_active, is_planned, requires_detail")
      .in("org_id", orgs).limit(5000),
    db.from("plants").select("id, name").in("id", plantIds),
  ]);
  if (tree.error || plants.error) return fail("No se ha podido leer lo aprendido.", 500);

  const nodes = (tree.data ?? []) as (CauseNode & { org_id: string })[];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const label = (n: CauseNode) => {
    const parent = n.parent_id ? byId.get(n.parent_id)?.name : null;
    return parent ? `${parent} · ${n.name}` : n.name;
  };
  return NextResponse.json({
    ok: true,
    rules: list.map((r) => {
      const now = byId.get(r.taxonomy_node_id);
      return {
        id: r.id, said: r.said, cause_id: r.taxonomy_node_id, cause: now ? label(now) : "—",
        plant: plantIds.length > 1 ? (plants.data ?? []).find((p: any) => p.id === r.plant_id)?.name ?? null : null,
        options: finalCauses(nodes.filter((n) => n.org_id === r.org_id), r.plant_id)
          .filter((n) => (n.is_planned === true) === (now?.is_planned === true))
          .map((n) => ({ id: n.id, name: label(n) })).sort((a, b) => a.name.localeCompare(b.name, "es")),
      };
    }),
  });
}

export async function PATCH(req: NextRequest) {
  const db = await session();
  if (!db) return fail("No autorizado", 401);
  const body = await req.json().catch(() => ({}));
  if (typeof body?.id !== "string" || typeof body?.taxonomy_node_id !== "string") return fail("Faltan datos.", 400);
  const { data: rule } = await db.from("machine_cause_rules").select("plant_id, said").eq("id", body.id).maybeSingle();
  if (!rule) return fail("Eso ya no está en la lista.", 404);
  const { data, error } = await db.rpc("teach_machine_cause", {
    p_plant_id: rule.plant_id, p_said: rule.said, p_taxonomy_node_id: body.taxonomy_node_id,
  });
  if (error?.code === "42501") return fail("No tienes permiso para cambiarlo.", 403);
  if (error?.code === "22023") return fail(error.message, 400);
  if (error) {
    console.error("PATCH /api/machine-causes", error.code, error.message);
    return fail("No se ha podido cambiar.", 500);
  }
  return NextResponse.json({ ok: true, changed: Number(data ?? 0) });
}

export async function DELETE(req: NextRequest) {
  const db = await session();
  if (!db) return fail("No autorizado", 401);
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return fail("Faltan datos.", 400);
  const { data, error } = await db.from("machine_cause_rules").delete().eq("id", id).select("id");
  if (error) return fail("No se ha podido olvidar.", 500);
  if (!data?.length) return fail("No tienes permiso o ya no está en la lista.", 403);
  return NextResponse.json({ ok: true });
}
