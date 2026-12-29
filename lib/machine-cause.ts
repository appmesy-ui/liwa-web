export type CauseNode = {
  id: string;
  parent_id: string | null;
  name: string;
  plant_id: string | null;
  is_active: boolean | null;
  is_planned: boolean | null;
  requires_detail: boolean | null;
};

/** Hasta aquí un paro no planificado es un microparo, y de eso se encarga la base. */
export const MICROSTOP_SECONDS = 300;

const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * La causa que manda la máquina, si coincide con una sola causa final de la planta y
 * del mismo tipo (planificada o no). Si hay duda devuelve null y el paro queda pendiente.
 */
export function machineCause(
  nodes: CauseNode[], plantId: string, stop: { notes?: string | null; is_planned: boolean; seconds: number }
): string | null {
  const said = typeof stop.notes === "string" ? plain(stop.notes) : "";
  if (!said || (!stop.is_planned && stop.seconds <= MICROSTOP_SECONDS)) return null;
  const parents = new Set(nodes.map((n) => n.parent_id));
  const found = nodes.filter((n) =>
    n.is_active !== false && n.parent_id && !parents.has(n.id) && !n.requires_detail &&
    (n.plant_id === null || n.plant_id === plantId) &&
    (n.is_planned === true) === stop.is_planned && plain(n.name) === said);
  return found.length === 1 ? found[0].id : null;
}
