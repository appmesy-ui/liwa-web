import { finalCauses, plainText } from "./machine-cause.ts";
import type { CauseNode } from "./machine-cause.ts";
import type { MachineState } from "./live-machines.ts";

/** Botones con causa en la tablet; el sexto es siempre «Otra causa». */
export const TABLET_BUTTONS = 5;
/** Pasado este tiempo ya no se pregunta: el paro sigue en Pendientes. */
export const ASK_WITHIN_MS = 60 * 60 * 1000;

export type TabletCause = { id: string; name: string; group: string | null };
/** `usual`: la causa que se suele dar a lo que dice la máquina, si hay una clara. */
export type TabletStop = { id: string; started_at: string; ended_at: string; duration_s: number; said: string | null; usual: string | null };
/** Un paro del turno. `ask`: se puede contestar desde la tablet. */
export type ShiftStop = TabletStop & { cause: string | null; ask: boolean };
export type TabletData = {
  ok: true;
  now: string;
  timezone: string | null;
  machine: { id: string; name: string };
  state: MachineState;
  since: string | null;
  /** Los del turno, del más reciente al más antiguo. Los microparos van solo contados y con la lista abierta. */
  stops: ShiftStop[];
  /** Los de turnos anteriores que siguen sin causa, también del más reciente al más antiguo. */
  older: TabletStop[];
  micro: { count: number; seconds: number } | null;
  pending: TabletStop[];
  causes: { buttons: TabletCause[]; others: TabletCause[] } | null;
};

/**
 * Las causas que se ofrecen: las elegidas para la máquina o, si no hay, las más usadas en
 * ella. El resto queda en «Otra causa», primero las no planificadas.
 */
export function tabletCauses(
  nodes: CauseNode[], plantId: string, chosen: string[], used: (string | null)[], microstopId: string | null
) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const all = finalCauses(nodes, plantId).filter((n) => n.id !== microstopId);
  const count = new Map<string, number>();
  for (const id of used) if (id) count.set(id, (count.get(id) ?? 0) + 1);
  const sorted = [...all].sort((a, b) =>
    Number(a.is_planned === true) - Number(b.is_planned === true) || a.name.localeCompare(b.name, "es"));
  const configured = chosen.map((id) => all.find((n) => n.id === id)).filter((n): n is CauseNode => !!n);
  const buttons = (configured.length ? configured : sorted
    .filter((n) => n.is_planned !== true)
    .sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0))
  ).slice(0, TABLET_BUTTONS);
  const show = (n: CauseNode): TabletCause =>
    ({ id: n.id, name: n.name, group: (n.parent_id && byId.get(n.parent_id)?.name) || null });
  return { buttons: buttons.map(show), others: sorted.filter((n) => !buttons.includes(n)).map(show) };
}

/** Respuestas que se miran para saber cuál es la habitual, y cuántas iguales hacen falta. */
const USUAL_LAST = 10;
const USUAL_MIN = 2;

/**
 * La causa habitual de un texto de la máquina: la más dada por personas en sus últimas
 * respuestas, si son al menos dos, la mitad o más, y sin empate. `answers`, de la más reciente a la más antigua.
 */
export function usualCause(said: string | null, answers: { notes: string | null; cause: string | null }[]): string | null {
  if (!said) return null;
  const key = plainText(said);
  const same = answers.filter((a) => {
    const text = plainText(a.notes ?? "");
    return a.cause && (text === key || text.startsWith(`${key} · `));
  }).slice(0, USUAL_LAST);
  const count = new Map<string, number>();
  for (const a of same) count.set(a.cause!, (count.get(a.cause!) ?? 0) + 1);
  const [first, second] = [...count].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= USUAL_MIN && first[1] * 2 >= same.length && first[1] !== second?.[1] ? first[0] : null;
}

/** Los botones con la causa habitual la primera; si estaba en «Otra causa», deja allí la última. */
export function usualFirst(causes: NonNullable<TabletData["causes"]>, usual: string | null) {
  const first = [...causes.buttons, ...causes.others].find((c) => c.id === usual);
  if (!first) return causes;
  const rest = causes.buttons.filter((c) => c !== first);
  const buttons = [first, ...rest].slice(0, TABLET_BUTTONS);
  return { buttons, others: [...rest.filter((c) => !buttons.includes(c)), ...causes.others.filter((c) => c !== first)] };
}

/** El paro por el que se pregunta: el que ya está en pantalla mientras siga pendiente; si no, el último. */
export function stopToAsk(pending: TabletStop[], current: string | null, skipped: string[]): TabletStop | null {
  const open = pending.filter((s) => !skipped.includes(s.id));
  return open.find((s) => s.id === current) ?? open[0] ?? null;
}

export const minutes = (sec: number) => Math.max(1, Math.round(sec / 60));

/** 4:26, 1:04:26 */
export function clock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
