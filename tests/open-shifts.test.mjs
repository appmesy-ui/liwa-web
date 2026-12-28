import test from "node:test";
import assert from "node:assert/strict";
import { loadOpenShifts, openProgress } from "../lib/open-shifts.ts";
import { machineState } from "../lib/live-machines.ts";

const min = (n) => n * 60_000;
const all = { start: -Infinity, end: Infinity };
const shift = { start: 0, end: min(480) };

test("un turno abierto se divide entre lo transcurrido", () => {
  assert.deepEqual(openProgress(shift, min(120), all, 90 * 60, [], []), { planned: 7200, availability: 0.75 });
});
test("los paros planificados ya pasados no cuentan y los futuros todavía no", () => {
  const stops = [{ start: min(60), end: min(80) }, { start: min(300), end: min(330) }];
  assert.deepEqual(openProgress(shift, min(120), all, 100 * 60, [], stops), { planned: 6000, availability: 1 });
});
test("el rango pedido solo cambia el peso, no el porcentaje", () => {
  assert.deepEqual(openProgress(shift, min(120), { start: min(90), end: min(600) }, 60 * 60, [], []),
    { planned: 1800, availability: 0.5 });
});
test("recién empezado no hay porcentaje", () => {
  assert.deepEqual(openProgress(shift, 0, all, 0, [], []), { planned: 0, availability: null });
});
test("los turnos cerrados se dejan como están y no consultan nada", async () => {
  const sb = { from() { throw new Error("no debía consultar"); } };
  const progress = await loadOpenShifts(sb, "o", [
    { shift_instance_id: "a", starts_at: "2027-01-20T05:00:00Z", ends_at: "2027-01-20T13:00:00Z" },
  ], Date.parse("2027-01-20T13:00:00Z"));
  assert.equal(progress({ shift_instance_id: "a", line_id: null, machine_id: null, run_time_s: 1 }), null);
});
test("estado de máquina por su último dato", () => {
  const w = (end, run) => ({ ts_start: new Date(end - min(5)).toISOString(), ts_end: new Date(end).toISOString(), run_time_s: run, good_units: 95, scrap_units: 5 });
  assert.equal(machineState(min(60), null, null).state, "no_shift");
  assert.equal(machineState(min(5), 0, null).state, "waiting");
  assert.equal(machineState(min(11), 0, null).state, "stale");
  assert.deepEqual(machineState(min(60), 0, w(min(58), 300)),
    { state: "run", last_at: new Date(min(58)).toISOString(), age_sec: 120, speed_u_min: 20 });
  assert.equal(machineState(min(60), 0, w(min(58), 0)).state, "stop");
  assert.equal(machineState(min(60), 0, w(min(49), 300)).state, "stale");
});
