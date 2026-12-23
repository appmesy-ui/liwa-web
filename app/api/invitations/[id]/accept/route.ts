// app/api/invitations/[id]/accept/route.ts
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const cookieStore = await cookies();
  const supabase = createRouteHandlerClient({ cookies: () => cookieStore as any });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  // La base comprueba email, estado y caducidad, y da el acceso en una sola operación.
  const { error } = await (supabase as any).schema("liwa").rpc("accept_invitation", { p_id: id });
  if (!error) return NextResponse.json({ ok: true });

  if (error.code === "42501") {
    return NextResponse.json({ error: "Esta invitación no corresponde a tu cuenta." }, { status: 403 });
  }
  if (error.code === "P0001") {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }
  console.error("[invitations] aceptar:", error);
  return NextResponse.json({ error: "No se pudo aceptar la invitación." }, { status: 500 });
}
