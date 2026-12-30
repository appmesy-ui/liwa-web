/** El fallo de la base en palabras de quien lo lee. */
export function friendly(e: { message?: string; code?: string } | null): string {
  const msg = String(e?.message ?? "").toLowerCase();
  const taken = (what: string) => `Ya existe ${what}.`;
  if (msg.includes("liwa_lines_plant_code_unq")) return taken("una línea con ese código en esta planta");
  if (msg.includes("liwa_lines_plant_name_unq")) return taken("una línea con ese nombre en esta planta");
  if (msg.includes("liwa_machines_line_code_unq")) return taken("una máquina con ese código en esta línea");
  if (msg.includes("liwa_machines_line_name_unq")) return taken("una máquina con ese nombre en esta línea");
  if (msg.includes("machines_ideal_cycle_positive")) return "El ciclo ideal debe ser mayor que 0.";
  if (msg.includes("duplicate key value")) return msg.includes("shift_templates") ? taken("un turno con ese nombre en esta planta") : taken("otro con esos datos");
  if (e?.code === "42501") return "No tienes permiso para cambiarlo.";
  return e?.message || "No se ha podido guardar.";
}
