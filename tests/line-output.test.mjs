import test from "node:test";
import assert from "node:assert/strict";
import { finishedUnits, outputByLine } from "../lib/line-output.ts";

const m = (id, line_id, x = {}) => ({ id, code: id, line_id, is_active: true, is_line_output: false, ...x });

test("la última máquina es la marcada, o la única de su línea", () => {
  const out = outputByLine([
    m("LLE", "l1"), m("PAL", "l1", { is_line_output: true }), m("ENV", "l2"), m("A", "l3"), m("B", "l3"),
    m("VIEJA", "l4", { is_active: false, is_line_output: true }), m("NUEVA", "l4"), m("SUELTA", null),
  ]);
  assert.deepEqual([...out].map(([l, x]) => [l, x.id]), [["l1", "PAL"], ["l2", "ENV"], ["l4", "NUEVA"]]);
});
test("terminadas: solo las buenas de la última máquina, por turno", () => {
  const rows = [
    { line_id: "l1", machine_id: "LLE", shift_instance_id: "s1", good_units: 1000 },
    { line_id: "l1", machine_id: "PAL", shift_instance_id: "s1", good_units: 950 },
    { line_id: "l1", machine_id: "PAL", shift_instance_id: "s2", good_units: 40 },
  ];
  const pal = m("PAL", "l1");
  assert.equal(finishedUnits(rows, "l1", pal), 990);
  assert.equal(finishedUnits(rows, "l1", pal, (s) => s === "s2"), 40);
  assert.equal(finishedUnits([], "l1", pal), 0);
  assert.equal(finishedUnits(rows, "l1", undefined), null);
});
