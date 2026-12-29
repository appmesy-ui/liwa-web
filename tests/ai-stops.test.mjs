import assert from "node:assert/strict";
import test from "node:test";
import { stopsForAi } from "../lib/ai-stops.ts";

const type = (name, minutes, causes) => ({
  name, minutes, count: causes.length, pct: 0, unclassified: false,
  causes: causes.map(([n, m]) => ({ name: n, minutes: m, count: 1, pct: 0 })),
});
const data = {
  unplanned: { minutes: 100, count: 3, types: [type("Microparos", 52, [["Atasco", 22], ["Sin producto", 30]]), type("Avería", 48, [["Avería eléctrica", 48]])] },
  planned: { minutes: 300, count: 1, types: [type("Paro programado", 300, [["Descanso", 300]])] },
};

test("los % no mezclan planificados y no planificados", () => {
  const r = stopsForAi(data);
  assert.equal(r.no_planificados.tipos[0].pct, "52%");
  assert.equal(r.planificados.tipos[0].pct, "100%");
  assert.deepEqual([r.no_planificados.descuenta_del_oee, r.planificados.descuenta_del_oee], [true, false]);
});

test("las causas van de mayor a menor entre todos los tipos, con su tipo", () => {
  const { causas } = stopsForAi(data).no_planificados;
  assert.deepEqual(causas.map((c) => [c.causa, c.tipo, c.pct]), [
    ["Avería eléctrica", "Avería", "48%"], ["Sin producto", "Microparos", "30%"], ["Atasco", "Microparos", "22%"],
  ]);
});

test("avisa de las causas que no enseña y aguanta un rango sin paros", () => {
  assert.equal(stopsForAi(data, 1).no_planificados.causas_no_mostradas, 2);
  const empty = { minutes: 0, count: 0, types: [] };
  assert.deepEqual(stopsForAi({ unplanned: empty, planned: empty }).no_planificados.causas, []);
});
