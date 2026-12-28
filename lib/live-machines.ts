/** Dos envíos normales del gateway (uno cada 5 minutos) sin llegar. */
export const STALE_AFTER_SEC = 600;

export type MachineState = "run" | "stop" | "stale" | "waiting" | "no_shift";
export type LastWindow = {
  ts_start: string;
  ts_end: string;
  run_time_s: number | null;
  good_units: number | null;
  scrap_units: number | null;
};

/** Estado de una máquina según el último dato que envió en su turno. */
export function machineState(now: number, shiftStart: number | null, last: LastWindow | null) {
  const none = { last_at: null, age_sec: null, speed_u_min: null };
  if (shiftStart === null) return { state: "no_shift" as MachineState, ...none };
  if (!last) {
    const late = (now - shiftStart) / 1000 > STALE_AFTER_SEC;
    return { state: (late ? "stale" : "waiting") as MachineState, ...none };
  }
  const age = Math.max(0, Math.floor((now - Date.parse(last.ts_end)) / 1000));
  if (age > STALE_AFTER_SEC) return { state: "stale" as MachineState, last_at: last.ts_end, age_sec: age, speed_u_min: null };
  const run = Number(last.run_time_s ?? 0);
  const units = Number(last.good_units ?? 0) + Number(last.scrap_units ?? 0);
  return {
    state: (run > 0 ? "run" : "stop") as MachineState,
    last_at: last.ts_end,
    age_sec: age,
    speed_u_min: run > 0 ? (units * 60) / run : 0,
  };
}
