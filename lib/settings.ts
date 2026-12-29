/** Minutos de un turno. Si termina antes de empezar, cruza la medianoche. */
export function shiftMinutes(start: string, end: string): number {
  const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return (at(end) - at(start) + 1440) % 1440;
}

export function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ") || "0 min";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12" más o menos unos meses */
export function addMonths(month: string, count: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + count, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** Los días del mes en semanas de lunes a domingo; null son los huecos del principio. */
export function monthDays(month: string): (string | null)[] {
  const [y, m] = month.split("-").map(Number);
  const gap = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [...Array(gap).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${pad(i + 1)}`)];
}

type Placed = { id: string; line_id: string | null; is_line_output: boolean };

/** Lleva una máquina al sitio de otra de su línea. La última de la línea no se mueve. */
export function moveMachine<T extends Placed>(rows: T[], id: string, over: string): T[] {
  const from = rows.findIndex((r) => r.id === id), to = rows.findIndex((r) => r.id === over);
  const a = rows[from], b = rows[to];
  if (!a || !b || a === b || !a.line_id || a.line_id !== b.line_id || a.is_line_output || b.is_line_output) return rows;
  const next = rows.slice();
  next.splice(from, 1);
  next.splice(to, 0, a);
  return next;
}

const COLORS = ["#ffd84d", "#5cc4ff", "#a78bfa", "#4fdc8b", "#ff9f7a", "#f78bd0"];
/** Un color por turno, en el orden en que empiezan. */
export const shiftColors = (ids: string[]) => new Map([...new Set(ids)].map((id, i) => [id, COLORS[i % COLORS.length]]));
