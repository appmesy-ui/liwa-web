import type { MachineState } from "./live-machines";

export type LiveMachine = {
  id: string;
  code: string;
  name: string | null;
  line_code: string | null;
  is_output: boolean;
  state: MachineState;
  last_at: string | null;
  age_sec: number | null;
  speed_u_min: number | null;
  units_good: number;
  units_scrap: number;
};

/** "45 s", "2 min 5 s", "8 h", "2 h 9 min" */
export function duration(sec: number) {
  const t = Math.max(0, Math.trunc(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const parts = h ? [h && `${h} h`, m && `${m} min`] : [m && `${m} min`, (!m || t % 60) && `${t % 60} s`];
  return parts.filter(Boolean).join(" ");
}

/** Lo mismo sin segundos sueltos a partir del minuto: "7 s", "12 min" */
export const minutes = (sec: number) => duration(sec < 60 ? sec : Math.floor(sec / 60) * 60);

/** Máquinas agrupadas por línea, en el orden en que llegan. */
export function groupByLine<T extends { line_code: string | null }>(machines: T[]): [string | null, T[]][] {
  const groups = new Map<string | null, T[]>();
  for (const m of machines) groups.set(m.line_code, [...(groups.get(m.line_code) ?? []), m]);
  return [...groups];
}

/** Lo que falta por llegar: qué máquinas y desde cuándo. */
export const silence = (m: LiveMachine) =>
  m.age_sec == null ? "nada en este turno" : `desde hace ${minutes(m.age_sec)}`;
