import test from "node:test";
import assert from "node:assert/strict";
import { runningStops } from "../lib/running-stops.ts";

const now = Date.parse("2026-12-30T10:00:00Z");
const w = (a, b, run_time_s) => ({ ts_start: `2026-12-30T${a}Z`, ts_end: `2026-12-30T${b}Z`, run_time_s, good_units: 0, scrap_units: 0 });
const shifts = [{ shift_instance_id: "s", plant_id: "p", starts_at: "2026-12-30T05:00:00Z", shift_instance_lines: [] }];
const m = (latest, running, extra = {}) => ({ id: "m", code: "M", name: "M", plant_id: "p", line_id: "l", latest: [latest].filter(Boolean), running: [running].filter(Boolean), ...extra });
const stopped = w("09:59:50", "10:00:00", 0);
const ran = w("09:50:00", "09:50:10", 10);
const stops = (machine, ended = [], at = now) => runningStops(at, [machine], shifts, ended);

test("una máquina que envía datos sin marcha está en un paro en curso, desde que dejó de marchar", () => {
  assert.deepEqual(stops(m(stopped, ran)), [{ machine_id: "m", started_at: ran.ts_end }]);
});
test("sin marcha en todo el turno, cuenta desde que empezó el turno", () => {
  assert.equal(stops(m(stopped, w("04:00:00", "04:00:10", 10)))[0].started_at, shifts[0].starts_at);
});
test("no hay paro en curso si marcha, si calla, sin turno o en otra planta", () => {
  assert.deepEqual(stops(m(ran, ran)), []);
  assert.deepEqual(stops(m(stopped, ran), [], now + 11 * 60_000), []);
  assert.deepEqual(stops(m(null, null)), []);
  assert.deepEqual(stops(m(stopped, ran, { plant_id: "otra" })), []);
});
test("deja de estar en curso cuando llega el paro terminado", () => {
  assert.deepEqual(stops(m(stopped, ran), [{ machine_id: "m", ended_at: stopped.ts_end }]), []);
  assert.equal(stops(m(stopped, ran), [{ machine_id: "m", ended_at: ran.ts_start }, { machine_id: "x", ended_at: stopped.ts_end }]).length, 1);
});
