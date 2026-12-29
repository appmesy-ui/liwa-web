import { machineSaid, noteWithSaid } from "./machine-cause.ts";

export type PendingStop = {
  id: string;
  startup_gap: boolean;
  plant_timezone: string | null;
  line_code: string | null;
  machine_code: string | null;
  machine_name: string | null;
  said: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_s: number | null;
};

type Noted = { notes?: string | null; source?: string | null; status?: string | null; startup_gap?: boolean | null };

/** Separa lo que dijo la máquina de lo que escribió una persona. */
export function splitNote(stop: Noted): { said: string | null; note: string } {
  const fromMachine = !stop.startup_gap && stop.status === "pending" && ["auto", "api"].includes(stop.source ?? "");
  return fromMachine ? { said: machineSaid(stop.notes), note: "" } : { said: null, note: stop.notes ?? "" };
}

/** La nota que se guarda. El texto de la máquina no se pierde aunque la persona escriba otra cosa. */
export function joinNote(stop: Noted, typed: string): string {
  const { said, note } = splitNote(stop);
  if (typed.trim() === note.trim()) return stop.notes ?? "";
  return said ? noteWithSaid(said, typed) : typed.trim();
}

export type CauseTree = { id: string; name: string; requires_detail: boolean | null; is_planned: boolean | null; children: CauseTree[] };
export type Cause = { id: string; name: string; planned: boolean; detail: boolean; final: boolean };
export type CauseGroup = { id: string; name: string | null; causes: Cause[] };
export type CauseType = { name: string; planned: boolean; groups: CauseGroup[] };

const key = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** "NO PLANIFICADO" se lee mejor como "No planificado". */
const readable = (s: string) => (s === s.toUpperCase() && s.length > 4 ? s[0] + s.slice(1).toLowerCase() : s);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "es");
const asCause = (n: CauseTree, name = n.name): Cause =>
  ({ id: n.id, name, planned: n.is_planned === true, detail: n.requires_detail === true, final: !n.children.length });

/** El árbol de causas, listo para elegir con un toque: tipo, grupo y causa. */
export function causeTypes(tree: CauseTree[]): CauseType[] {
  const types = new Map<string, CauseType>();
  for (const root of tree.filter((n) => n.children.length)) {
    const type = types.get(key(root.name)) ?? { name: readable(root.name), planned: root.is_planned === true, groups: [] };
    types.set(key(root.name), type);
    const loose = root.children.filter((n) => !n.children.length).sort(byName);
    for (const group of root.children.filter((n) => n.children.length).sort(byName)) {
      const causes = group.children.slice().sort(byName).map((n) => asCause(n));
      const same = causes.length === 1 && key(causes[0].name) === key(group.name);
      type.groups.push({ id: group.id, name: group.name, causes: same ? causes : [...causes, asCause(group, "Sin concretar")] });
    }
    if (loose.length) type.groups.push({ id: root.id, name: null, causes: loose.map((n) => asCause(n)) });
  }
  return [...types.values()].sort((a, b) => Number(a.planned) - Number(b.planned));
}

/** "6 min 30 s", "2 h 5 min" */
export function stopLength(seconds: number | null): [number, string][] {
  if (seconds == null || !Number.isFinite(seconds)) return [];
  const t = Math.max(0, Math.round(seconds));
  if (t < 60) return [[t, "s"]];
  if (t < 3600) return [[Math.floor(t / 60), "min"], [t % 60, "s"]];
  return [[Math.floor(t / 3600), "h"], [Math.floor((t % 3600) / 60), "min"]];
}

/** Al clasificar uno se pasa al siguiente de la lista; si era el último, al anterior. */
export function nextStop(stops: { id: string }[], id: string): string | null {
  const at = stops.findIndex((r) => r.id === id);
  return (at < 0 ? stops[0] : stops[at + 1] ?? stops[at - 1])?.id ?? null;
}

const cell = (v: unknown) => (/[",\n\r]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));

export function pendingCsv(stops: PendingStop[]): string {
  const head = ["id", "line_code", "machine_code", "machine_text", "startup_gap", "plant_timezone", "started_at", "ended_at", "duration_min"];
  return [head, ...stops.map((r) => [
    r.id, r.line_code, r.machine_code, r.said, r.startup_gap, r.plant_timezone, r.started_at, r.ended_at,
    r.duration_s == null ? "" : Math.round(r.duration_s / 60),
  ])].map((row) => row.map(cell).join(",")).join("\n");
}
