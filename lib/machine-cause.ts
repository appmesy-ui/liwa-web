export type CauseNode = {
  id: string;
  parent_id: string | null;
  name: string;
  plant_id: string | null;
  is_active: boolean | null;
  is_planned: boolean | null;
  requires_detail: boolean | null;
};
/** Lo que alguien de la planta enseñó: qué causa es cada texto de la máquina. */
export type CauseRule = { plant_id: string; said_key: string; taxonomy_node_id: string };

/** Hasta aquí un paro no planificado es un microparo, y de eso se encarga la base. */
export const MICROSTOP_SECONDS = 300;

/** Sin acentos, mayúsculas ni espacios de más. Igual que liwa.machine_text_key en la base. */
export const plainText = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Lo que dijo la máquina, o null si no dice una causa (nada, o la marca de quien envía el dato). */
export function machineSaid(notes: string | null | undefined): string | null {
  const text = (notes ?? "").replace(/\s+/g, " ").trim();
  return !text || /^paro( sin causa)?$|gateway|^liwa_/.test(plainText(text)) ? null : text;
}

type Taught = { startup_gap: boolean; source: string | null; is_planned: boolean; duration_s: number | null; notes: string | null };

/** El texto de la máquina que se puede enseñar con este paro, o null. */
export function teachable(ev: Taught): string | null {
  if (ev.startup_gap || !["auto", "api"].includes(ev.source ?? "")) return null;
  if (!ev.is_planned && (ev.duration_s ?? 0) <= MICROSTOP_SECONDS) return null;
  const said = machineSaid(ev.notes);
  return said && said.length <= 200 ? said : null;
}

/** La nota de quien clasifica, sin perder lo que dijo la máquina: "Avería de la válvula · cambiada la junta". */
export function noteWithSaid(said: string, note: string): string {
  const text = note.replace(/[^\S\n]+/g, " ").trim();
  const rest = (text.startsWith(said) ? text.slice(said.length) : text).replace(/^[\s·.,;:–-]+/, "");
  return rest ? `${said} · ${rest}` : said;
}

/** Causas finales que se pueden poner solas en esa planta. */
export function finalCauses<T extends CauseNode>(nodes: T[], plantId: string): T[] {
  const parents = new Set(nodes.map((n) => n.parent_id));
  return nodes.filter((n) =>
    n.is_active !== false && n.parent_id && !parents.has(n.id) && !n.requires_detail &&
    (n.plant_id === null || n.plant_id === plantId));
}

/**
 * La causa que manda la máquina: la que la planta enseñó para ese texto o, si no, la
 * única causa final que se llama igual. Siempre del mismo tipo (planificada o no). Si
 * hay duda devuelve null y el paro queda pendiente.
 */
export function machineCause(
  nodes: CauseNode[], plantId: string,
  stop: { notes?: string | null; is_planned: boolean; seconds: number }, rules: CauseRule[] = []
): string | null {
  const said = typeof stop.notes === "string" ? plainText(stop.notes) : "";
  if (!said || (!stop.is_planned && stop.seconds <= MICROSTOP_SECONDS)) return null;
  const causes = finalCauses(nodes, plantId).filter((n) => (n.is_planned === true) === stop.is_planned);
  const rule = rules.find((r) => r.plant_id === plantId && r.said_key === said);
  if (rule && causes.some((n) => n.id === rule.taxonomy_node_id)) return rule.taxonomy_node_id;
  const found = causes.filter((n) => plainText(n.name) === said);
  return found.length === 1 ? found[0].id : null;
}
