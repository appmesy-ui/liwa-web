// lib/supabase/client.ts
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente del navegador. Guarda la sesión en cookies, igual que el servidor:
 * con la sesión en localStorage, quien se registraba quedaba fuera del resto de la app.
 */
export function getSupabaseBrowserClient(): SupabaseClient<any, any, any> {
  return createClientComponentClient() as unknown as SupabaseClient<any, any, any>;
}
