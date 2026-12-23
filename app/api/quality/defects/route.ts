// app/api/quality/defects/route.ts
import { NextResponse } from "next/server";
import { requireOrg } from "@/lib/auth/org-access";

export const dynamic = "force-dynamic";

/**
 * Defectos por línea. LIWA todavía no tiene una tabla de defectos por tipo, así
 * que se devuelve vacío y se indica con meta.tracked = false (nunca cifras de ejemplo).
 */
export async function GET(req: Request) {
  const access = await requireOrg();
  if (access.ok === false) return access.response;

  const line = new URL(req.url).searchParams.get("line");
  if (!line) {
    return NextResponse.json(
      { ok: false, error: "missing 'line' parameter" },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    rows: [],
    meta: { units_total: null, tracked: false },
  });
}
