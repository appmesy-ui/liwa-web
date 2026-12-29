import test from "node:test";
import assert from "node:assert/strict";
import { machineCause, machineSaid, noteWithSaid } from "../lib/machine-cause.ts";

const n = (id, parent_id, name, x = {}) =>
  ({ id, parent_id, name, plant_id: "p1", is_active: true, is_planned: false, requires_detail: false, ...x });
const nodes = [
  n("np", null, "NO PLANIFICADO"), n("av", "np", "Avería"), n("elec", "av", "Avería eléctrica"),
  n("pl", null, "PLANIFICADO", { is_planned: true }), n("pr", "pl", "Paro programado", { is_planned: true }),
  n("limp", "pr", "Limpieza", { is_planned: true }), n("x1", "av", "Atasco"), n("x2", "np", "Atasco"),
  n("old", "av", "Correa", { is_active: false }), n("det", "av", "Otros", { requires_detail: true }),
  n("p2", "av", "Sensor", { plant_id: "p2" }),
];
const cause = (notes, x = {}) => machineCause(nodes, "p1", { notes, is_planned: false, seconds: 600, ...x });

test("reconoce la causa aunque cambien mayúsculas, acentos o espacios", () => {
  assert.equal(cause("Avería eléctrica"), "elec");
  assert.equal(cause("  AVERIA  electrica "), "elec");
  assert.equal(cause("Limpieza", { is_planned: true, seconds: 60 }), "limp");
});
test("si hay duda, queda pendiente", () => {
  for (const x of ["Paro sin causa", "", null, undefined, "Avería", "Atasco", "Correa", "Otros", "Sensor", "Limpieza"]) {
    assert.equal(cause(x), null, String(x));
  }
  assert.equal(cause("Avería eléctrica", { is_planned: true }), null);
});
test("un paro corto sigue siendo microparo", () => {
  assert.equal(cause("Avería eléctrica", { seconds: 300 }), null);
  assert.equal(cause("Avería eléctrica", { seconds: 301 }), "elec");
});

test("lo que enseñó la planta manda, solo en esa planta y del mismo tipo", () => {
  const rules = [
    { plant_id: "p1", said_key: "averia de una valvula de llenado", taxonomy_node_id: "elec" },
    { plant_id: "p2", said_key: "sensor sucio", taxonomy_node_id: "elec" },
    { plant_id: "p1", said_key: "correa vieja", taxonomy_node_id: "old" },
  ];
  const c = (notes, x = {}) => machineCause(nodes, "p1", { notes, is_planned: false, seconds: 600, ...x }, rules);
  assert.equal(c("Avería de una válvula de llenado"), "elec");
  assert.equal(c("Avería de una válvula de llenado", { seconds: 200 }), null);
  assert.equal(c("Avería de una válvula de llenado", { is_planned: true }), null);
  assert.equal(c("Sensor sucio"), null);
  assert.equal(c("Correa vieja"), null, "una causa dada de baja no se pone");
});
test("lo que no dice una causa no se puede enseñar", () => {
  for (const x of ["Paro sin causa", "PARO", "ingested from Gateway", "liwa_sim", " ", null]) assert.equal(machineSaid(x), null, String(x));
  assert.equal(machineSaid("  Avería de  válvula "), "Avería de válvula");
});
test("la nota no borra lo que dijo la máquina", () => {
  assert.equal(noteWithSaid("Avería X", "Avería X"), "Avería X");
  assert.equal(noteWithSaid("Avería X", ""), "Avería X");
  assert.equal(noteWithSaid("Avería X", "Cambiada la junta"), "Avería X · Cambiada la junta");
  assert.equal(noteWithSaid("Avería X", "Avería X, cambiada la junta"), "Avería X · cambiada la junta");
});
