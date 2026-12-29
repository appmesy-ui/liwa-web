import test from "node:test";
import assert from "node:assert/strict";
import { stoppedShare, stopsByMachine } from "../lib/stop-timeline.ts";
import { axisTop, pareto } from "../lib/pareto.ts";
import { periodOf, rangeOf } from "../lib/ranges.ts";

const at = (min) => new Date(Date.UTC(2026, 11, 28, 6, min)).toISOString();
const range = { start: Date.parse(at(0)), end: Date.parse(at(100)) };
const lines = new Map([["l1", ["A", "B"]]]);
const ev = (a, b, x = {}) => ({ line_id: "l1", machine_id: "A", started_at: at(a), ended_at: b == null ? null : at(b), is_planned: false, status: "classified", ...x });

test("cronología: recorta al rango, distingue clases y reparte lo que para la línea", () => {
  const out = stopsByMachine(
    [ev(-5, 5), ev(10, 11, { status: "pending" }), ev(20, 30, { is_planned: true, machine_id: null }), ev(90, null), ev(200, 210)],
    [{ line_id: "l1", start_ts: at(40), end_ts: at(45), motivo: "Descanso" }], lines, range, Date.parse(at(95)));
  assert.deepEqual(out.get("A"), [[2400, 300, 1], [0, 300, 0], [600, 60, 2], [1200, 600, 1], [5400, 300, 0]]);
  assert.deepEqual(out.get("B"), [[2400, 300, 1], [1200, 600, 1]]);
});
test("en rangos largos, cada tramo dice qué parte estuvo parada y nunca más del todo", () => {
  assert.deepEqual(stoppedShare([[50, 100, 0]], 400, 4), [[0.5, 0, 0], [0.5, 0, 0], [0, 0, 0], [0, 0, 0]]);
  assert.deepEqual(stoppedShare([[0, 100, 0], [0, 100, 1]], 100, 1), [[0.5, 0.5, 0]]);
  assert.deepEqual(stoppedShare([[90, 50, 0]], 100, 2)[1], [0.2, 0, 0]);
});
test("Pareto: acumula hasta el 100 % y marca lo que queda tras el 80 %", () => {
  const items = [{ name: "Avería", minutes: 20, count: 3 }, { name: "Microparos", minutes: 248, count: 200 }, { name: "Espera", minutes: 187, count: 30 }];
  const rows = pareto(items, "minutes");
  assert.deepEqual(rows.map((r) => [r.name, r.beyond]), [["Microparos", false], ["Espera", false], ["Avería", true]]);
  assert.equal(Math.round(rows[2].acc), 100);
  assert.deepEqual(pareto(items, "count").map((r) => r.beyond), [false, true, true]);
  assert.deepEqual([248, 200, 3, 0, 7700].map(axisTop), [250, 200, 5, 5, 10000]);
});
test("reconoce el periodo de los botones", () => {
  for (const r of ["24h", "7d", "30d"]) assert.equal(rangeOf(periodOf(r)), r);
  assert.equal(rangeOf({ from: at(0), to: at(600) }), null);
});
