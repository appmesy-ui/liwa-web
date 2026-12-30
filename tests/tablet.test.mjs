import test from "node:test";
import assert from "node:assert/strict";
import { clock, minutes, stopToAsk, tabletCauses, usualCause, usualFirst } from "../lib/tablet.ts";

const n = (id, parent_id, name, x = {}) =>
  ({ id, parent_id, name, plant_id: null, is_active: true, is_planned: false, requires_detail: false, ...x });
const nodes = [
  n("np", null, "NO PLANIFICADO"), n("av", "np", "Avería"), n("es", "np", "Espera"),
  n("mec", "av", "Avería mecánica"), n("ele", "av", "Avería eléctrica"), n("cab", "av", "Avería del cabezal"),
  n("mat", "es", "Falta de material"), n("sal", "es", "Salida llena"), n("sin", "es", "Sin producto"),
  n("mic", "es", "Microparos"), n("otra", "es", "De otra planta", { plant_id: "p2" }),
  n("pl", null, "PLANIFICADO", { is_planned: true }), n("pr", "pl", "Paro programado", { is_planned: true }),
  n("lim", "pr", "Limpieza", { is_planned: true }),
];
const ids = (l) => l.map((c) => c.id);

test("ofrece las causas elegidas, en su orden, y el resto en «Otra causa»", () => {
  const r = tabletCauses(nodes, "p1", ["sin", "cab", "borrada"], [], "mic");
  assert.deepEqual(ids(r.buttons), ["sin", "cab"]);
  assert.deepEqual(ids(r.others), ["ele", "mec", "mat", "sal", "lim"]);
  assert.equal(r.buttons[1].group, "Avería");
});

test("sin elegir nada, van primero las más usadas y nunca las planificadas ni los microparos", () => {
  const r = tabletCauses(nodes, "p1", [], ["sal", "sal", "mat", "mic", "lim", "lim", "lim", null], "mic");
  assert.deepEqual(ids(r.buttons), ["sal", "mat", "cab", "ele", "mec"]);
  assert.deepEqual(ids(r.others), ["sin", "lim"]);
});

test("no cambia la pregunta mientras el paro siga pendiente", () => {
  const p = [{ id: "nuevo" }, { id: "viejo" }];
  assert.equal(stopToAsk(p, null, []).id, "nuevo");
  assert.equal(stopToAsk(p, "viejo", []).id, "viejo");
  assert.equal(stopToAsk(p, "viejo", ["viejo"]).id, "nuevo");
  assert.equal(stopToAsk(p, "nuevo", ["viejo", "nuevo"]), null);
});

const a = (notes, cause) => ({ notes, cause });

test("la causa habitual: la más dada al mismo texto, con o sin nota y sin mirar acentos", () => {
  const said = "Avería de la válvula";
  assert.equal(usualCause(said, [a("averia de la valvula", "mec"), a("Avería de la válvula · junta nueva", "mec"), a("Otra cosa", "sal")]), "mec");
  assert.equal(usualCause(said, [a(said, "mec"), a(said, "sal"), a(said, "cab"), a(said, "mec")]), "mec");
});

test("sin una causa clara no se sugiere nada", () => {
  const said = "Avería de la válvula";
  assert.equal(usualCause(null, [a(null, "mec"), a(null, "mec")]), null);
  assert.equal(usualCause(said, [a(said, "mec")]), null);
  assert.equal(usualCause(said, [a(said, "mec"), a(said, "mec"), a(said, "sal"), a(said, "sal")]), null);
  assert.equal(usualCause(said, ["mec", "mec", "sal", "cab", "ele"].map((c) => a(said, c))), null);
  assert.equal(usualCause(said, [...Array(10).fill(a(said, "sal")), ...Array(30).fill(a(said, "mec"))]), "sal");
});

test("la habitual sale la primera, también si estaba en «Otra causa», y no se pierde ninguna", () => {
  const r = tabletCauses(nodes, "p1", ["sin", "cab", "sal", "mat", "ele"], [], "mic");
  assert.deepEqual(ids(usualFirst(r, "sal").buttons), ["sal", "sin", "cab", "mat", "ele"]);
  const moved = usualFirst(r, "mec");
  assert.deepEqual(ids(moved.buttons), ["mec", "sin", "cab", "sal", "mat"]);
  assert.deepEqual(ids(moved.others), ["ele", "lim"]);
  assert.equal(usualFirst(r, "borrada"), r);
  assert.equal(usualFirst(r, null), r);
});

test("tiempos", () => {
  assert.equal(clock(266.9), "4:26");
  assert.equal(clock(3866), "1:04:26");
  assert.equal(clock(-3), "0:00");
  assert.equal(minutes(342), 6);
  assert.equal(minutes(10), 1);
});
