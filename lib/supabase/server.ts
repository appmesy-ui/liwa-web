import { cookies } from "next/headers";
import { createServerComponentClient } from "@supabase/auth-helpers-nextjs";

export async function getSupabaseServerClient() {
  // Para App Router: el helper ya gestiona cookies/sesión
  const cookieStore = await cookies();
  return createServerComponentClient({ cookies: () => cookieStore as any });
}
