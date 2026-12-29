export const RANGES = {
  "24h": { days: 1, label: "24 h", long: "Últimas 24 horas", units: "Turnos de las últimas 24 h" },
  "7d": { days: 7, label: "7 días", long: "Últimos 7 días", units: "Turnos de 7 días" },
  "30d": { days: 30, label: "30 días", long: "Últimos 30 días", units: "Turnos de 30 días" },
} as const;
export type Range = keyof typeof RANGES;
export type Period = { from: string; to: string };

const DAY = 24 * 3600 * 1000;

export function periodOf(range: Range, now = new Date()): Period {
  const start = new Date(now);
  start.setDate(now.getDate() - RANGES[range].days);
  return { from: start.toISOString(), to: now.toISOString() };
}

/** Qué botón corresponde a unas fechas. Null si son otras. El cambio de hora mueve el día una hora. */
export function rangeOf({ from, to }: Period): Range | null {
  const days = (Date.parse(to) - Date.parse(from)) / DAY;
  return (Object.keys(RANGES) as Range[]).find((r) => Math.abs(RANGES[r].days - days) < 0.05) ?? null;
}
