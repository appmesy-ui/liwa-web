import test from "node:test";
import assert from "node:assert/strict";
import { stopBreakdown } from "../lib/stop-breakdown.ts";

const at = (min) => new Date(Date.UTC(2026, 11, 28, 6, min)).toISOString();
const range = { start: Date.parse(at(0)), end: Date.parse(at(480)) };
const now = Date.parse(at(1000));
const machines = new Map([["l1", ["A", "B"]]]);
const ev = (a, b, x = {}) => ({
  line_id: "l1", machine_id: "A", started_at: at(a), ended_at: b == null ? null : at(b), is_planned: false,
  status: "classified", level1: "NO PLANIFICADO", level2: "Avería", level3: "Avería eléctrica", ...x,
});
const names = (g) => g.types.map((t) => [t.name, t.minutes, Math.round(t.pct)]);

test("reparte por tipo y causa, y separa lo que no tiene causa", () => {
  const { unplanned, planned } = stopBreakdown([
    ev(0, 30), ev(40, 50, { level3: "Avería mecánica" }), ev(60, 80, { level2: "Espera", level3: "Sin producto" }),
    ev(90, 110, { status: "pending", level1: null, level2: null, level3: null }),
    ev(120, 140, { is_planned: true, level2: "Paro programado", level3: "Limpieza" }),
  ], [], machines, range, now);
  assert.deepEqual(names(unplanned), [["Avería", 40, 50], ["Espera", 20, 25], ["Sin clasificar", 20, 25]]);
  assert.deepEqual(unplanned.types[0].causes.map((c) => [c.name, c.pct]), [["Avería eléctrica", 75], ["Avería mecánica", 25]]);
  assert.deepEqual(names(planned), [["Paro programado", 20, 100]]);
});
test("recorta al rango y un paro abierto llega hasta ahora", () => {
  const { unplanned } = stopBreakdown([ev(-20, 10), ev(470, 500), ev(100, null)], [], machines, range, Date.parse(at(130)));
  assert.equal(unplanned.minutes, 10 + 30);
});
test("lo que para la línea cuenta por máquina, y el calendario no duplica lo que avisó la máquina", () => {
  const { unplanned, planned } = stopBreakdown(
    [ev(0, 5, { machine_id: null }), ev(100, 120, { is_planned: true, level2: "Paro programado", level3: "Descanso" })],
    [{ line_id: "l1", start_ts: at(100), end_ts: at(130), motivo: "Descanso" }], machines, range, now);
  assert.equal(unplanned.minutes, 10);
  assert.deepEqual(names(planned).map((x) => x.slice(0, 2)), [["Programado en el calendario", 40], ["Paro programado", 20]]);
});
test("un paro del calendario que aún no ha llegado no cuenta", () => {
  const { planned } = stopBreakdown([], [{ line_id: "l1", start_ts: at(100), end_ts: at(130), motivo: "Descanso" }], machines, range, Date.parse(at(60)));
  assert.deepEqual(planned, { minutes: 0, count: 0, types: [] });
});
test("los microparos se reparten por la causa que mandó la máquina", () => {
  const micro = (a, b, notes) => ev(a, b, { level2: "Microparos", level3: "Microparos", taxonomy_node_id: "m", notes });
  const { unplanned } = stopBreakdown([
    micro(0, 4, "Sin producto"), micro(10, 12, "Sin producto: espera a llenadora"), micro(20, 23, "Atasco"), micro(30, 31, "ATASCO "),
    micro(40, 41, "Se alarga: descanso"), micro(50, 52, "Paro sin causa"), micro(60, 61, null), micro(70, 71, "ingested from Gateway"),
    ev(100, 110, { taxonomy_node_id: "x", notes: "Atasco" }),
  ], [], machines, range, now, new Set(["m"]));
  const g = unplanned.types.find((t) => t.name === "Microparos");
  assert.deepEqual(g.causes.map((c) => [c.name, c.minutes, c.count]),
    [["Sin producto", 6, 2], ["Atasco", 4, 2], ["Sin causa indicada", 4, 3], ["Se alarga: descanso", 1, 1]]);
  assert.deepEqual(unplanned.types.find((t) => t.name === "Avería").causes.map((c) => c.name), ["Avería eléctrica"]);
});
