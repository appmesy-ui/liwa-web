import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { requirePlantTimezone } from "./plant-time";

export class ReportPlantError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Consulta de planta con la sesión del usuario y RLS, nunca con el cliente
// privilegiado. Solo Live puede pedir la primera planta visible por defecto.
export async function getScopedPlant(plantId: string | null, allowDefault = false) {
  if (!plantId && !allowDefault) throw new ReportPlantError("Selecciona una planta.", 400);
  const cookieStore = await cookies();
  const sb = createRouteHandlerClient({ cookies: () => cookieStore as any });
  const { data: userData, error: authError } = await sb.auth.getUser();
  if (authError || !userData.user) throw new ReportPlantError("Inicia sesión.", 401);
  let query = sb.schema("liwa").from("plants").select("id, org_id, name, timezone");
  if (plantId) query = query.eq("id", plantId);
  else query = query.order("name").order("id").limit(1);
  const { data, error } = await query.maybeSingle();
  if (error || !data) throw new ReportPlantError("Planta no disponible para este usuario.", 403);
  return {
    id: data.id as string, orgId: data.org_id as string,
    name: data.name as string, timezone: (data.timezone ?? null) as string | null,
  };
}

export async function getReportPlant(plantId: string | null, allowDefault = false) {
  const plant = await getScopedPlant(plantId, allowDefault);
  try {
    return { ...plant, timezone: requirePlantTimezone(plant.timezone) };
  } catch (e: any) {
    throw new ReportPlantError(e.message, 422);
  }
}
