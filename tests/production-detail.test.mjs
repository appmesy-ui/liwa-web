import test from "node:test";
import assert from "node:assert/strict";
import { binCount, binProduction, binShifts, byShift, pace, ratios, scrapBars, weigh } from "../lib/production-detail.ts";

const T = Date.parse("2026-12-28T06:00:00Z");
const H = 3600e3;
const iso = (h) => new Date(T + h * H).toISOString();
const range = { start: T, end: T + 24 * H };
const row = (x = {}) => ({ shift_instance_id: "a", line_id: "l", machine_id: "m", good_units: 90, scrap_units: 10, planned_time_s: 8 * 3600, run_time_s: 100, ideal_cycle_s: "0.5", availability: "0.8", performance: "0.9", quality: "0.9", ...x });
const shift = (id, from, to, name = "Turno mañana") => [id, { shift_instance_id: id, template_name: name, starts_at: iso(from), ends_at: iso(to) }];

test("tramos: cuarto de hora en un día, turno en una semana y día en un mes", () => {
  assert.deepEqual([24, 25, 7 * 24, 30 * 24, 0.1].map((h) => binCount(h * 3600)), [96, 100, 21, 30, 1]);
});
test("reparte la producción y usa la velocidad de la máquina si la ventana no la trae", () => {
  const p = (h, good, scrap, run, ideal_cycle_s = "0.5") => ({ ts_start: iso(h), good_units: good, scrap_units: scrap, run_time_s: run, ideal_cycle_s });
  const bins = binProduction([p(0, 90, 10, 60), p(0.1, 100, 0, 60, null), p(23.99, 5, 5, 10), p(24, 1, 1, 1), p(-1, 1, 1, 1)], range, 96, 0.4);
  assert.deepEqual(bins, [[0, 200, 10, 120, 90], [95, 10, 5, 10, 5]]);
});
test("ritmo: hueco donde apenas hubo marcha", () => {
  const values = pace([{ bins: [[0, 0, 0, 600, 540], [1, 0, 0, 20, 20]] }], 3, 2700);
  assert.deepEqual(values, [0.9, null, null]);
});
test("en rangos largos cada turno cae en un solo tramo, aunque empiece antes", () => {
  const shifts = new Map([shift("a", -7, 1), shift("b", 8, 16)]);
  const bins = binShifts([row(), row({ shift_instance_id: "b", scrap_units: 3 })], shifts, range, 3);
  assert.deepEqual(bins.map((b) => [b[0], b[2]]), [[0, 10], [1, 3]]);
});
test("pesa cada turno por lo que cae en el rango; el abierto, por lo transcurrido", () => {
  const shifts = new Map([shift("a", -4, 4), shift("b", 16, 24)]);
  const open = (r) => (r.shift_instance_id === "b" ? { planned: 3600, availability: 0.5 } : null);
  const w = weigh([row(), row({ shift_instance_id: "b", performance: "0.5" })], shifts, range, open);
  assert.deepEqual(w.map((x) => x.weight), [4 * 3600, 3600]);
  const r = ratios(w);
  assert.equal(r.availability.toFixed(4), "0.7400");
  assert.equal(r.performance.toFixed(4), "0.8200");
  assert.equal(ratios([]).quality, null);
});
test("rechazos agrupados y turnos: uno a uno en un día, por nombre en rangos largos", () => {
  assert.deepEqual(scrapBars([{ bins: [[0, 0, 2, 0, 0], [1, 0, 3, 0, 0], [2, 0, 4, 0, 0]] }], 3, 2), [[5, 4]]);
  const s = (name, open, weight, performance) => ({ name, open, weight, performance, quality: null, starts_at: "s", ends_at: "e" });
  const f = [() => "28 dic", (x) => (x === "s" ? "14:00" : "22:00")];
  const list = [s("Tarde", false, 1, 0.5), s("Tarde", true, 3, 0.9), s(null, false, 1, 0.7)];
  assert.deepEqual(byShift(list, "performance", false, ...f).map((r) => r.label), ["28 dic, 14:00 a 22:00", "En curso, desde las 14:00", "28 dic, 14:00 a 22:00"]);
  assert.deepEqual(byShift(list, "performance", true, ...f), [{ label: "14:00 a 22:00", value: 0.7 }, { label: "Tarde", value: 0.8 }]);
});
