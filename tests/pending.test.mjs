import test from "node:test";
import assert from "node:assert/strict";
import { toCsv } from "../lib/csv.ts";
import { daysLabel } from "../lib/days.ts";
import { causeTypes, joinNote, nextStop, pendingCsv, splitNote, stopLength } from "../lib/pending.ts";

const n = (id, name, children = [], is_planned = false, requires_detail = false) => ({ id, name, children, is_planned, requires_detail });
const auto = (notes) => ({ notes, source: "api", status: "pending" });

test("separa el texto de la máquina de la nota de una persona", () => {
  assert.deepEqual(splitNote(auto("Avería de la válvula")), { said: "Avería de la válvula", note: "" });
  assert.deepEqual(splitNote(auto("Paro sin causa")), { said: null, note: "" });
  assert.deepEqual(splitNote({ notes: "cambiada", source: "manual", status: "pending" }), { said: null, note: "cambiada" });
  assert.deepEqual(splitNote({ ...auto("Avería · cambiada"), status: "classified" }), { said: null, note: "Avería · cambiada" });
  assert.equal(splitNote({ ...auto("x"), startup_gap: true }).said, null);
});
test("al guardar no se pierde lo que dijo la máquina", () => {
  assert.equal(joinNote(auto("Avería de la válvula"), ""), "Avería de la válvula");
  assert.equal(joinNote(auto("Avería de la válvula"), " cambiada la junta "), "Avería de la válvula · cambiada la junta");
  assert.equal(joinNote(auto("Paro sin causa"), ""), "Paro sin causa");
  assert.equal(joinNote(auto("Paro sin causa"), "atasco"), "atasco");
  assert.equal(joinNote({ notes: "vieja", source: "manual", status: "pending" }, ""), "");
});
test("causas por tipo y grupo, sin repetir tipos y con el grupo sin concretar", () => {
  const types = causeTypes([
    n("p", "PLANIFICADO", [n("pp", "Paro programado", [n("d", "Descanso", [], true)], true)], true),
    n("a", "NO PLANIFICADO", [n("m", "Microparos", [n("mm", "Microparos")]), n("s", "Sin luz"), n("av", "Avería", [n("e", "Eléctrica", [], false, true)])]),
    n("b", "No planificado", [n("es", "Espera", [n("sp", "Sin producto")])]),
    n("z", "Vacío"),
  ]);
  assert.deepEqual(types.map((t) => [t.name, t.groups.map((g) => [g.name, g.causes.map((c) => c.name)])]), [
    ["No planificado", [["Avería", ["Eléctrica", "Sin concretar"]], ["Microparos", ["Microparos"]], [null, ["Sin luz"]], ["Espera", ["Sin producto", "Sin concretar"]]]],
    ["Planificado", [["Paro programado", ["Descanso", "Sin concretar"]]]],
  ]);
  const [electric, loose] = types[0].groups[0].causes;
  assert.deepEqual([electric.detail, electric.final, loose.id, loose.final], [true, true, "av", false]);
});
test("duración, siguiente paro y CSV", () => {
  assert.deepEqual([null, 43, 332, 7500].map(stopLength), [[], [[43, "s"]], [[5, "min"], [32, "s"]], [[2, "h"], [5, "min"]]]);
  const list = [{ id: "1" }, { id: "2" }, { id: "3" }];
  assert.deepEqual(["1", "3", "9"].map((id) => nextStop(list, id)), ["2", "2", "1"]);
  assert.equal(nextStop([{ id: "1" }], "1"), null);
  const csv = toCsv(pendingCsv([{ id: "1", line_code: "L1", machine_code: "LLE", said: 'Dice "a", b', startup_gap: false, plant_timezone: null, started_at: "s", ended_at: null, duration_s: 332 }]));
  assert.equal(csv.split("\n")[1], '1;L1;LLE;"Dice ""a"", b";false;;s;;6');
});
test("fechas en pocas palabras", () => {
  const label = (from, to) => daysLabel({ from, to });
  assert.deepEqual([label("", ""), label("2026-12-22", "2026-12-29"), label("2026-11-28", "2026-12-03"), label("2026-12-29", "2026-12-29"), label("2026-12-29", ""), label("", "2026-12-29")],
    ["Todas las fechas", "22 a 29 dic", "28 nov a 3 dic", "29 dic", "Desde el 29 dic", "Hasta el 29 dic"]);
});
