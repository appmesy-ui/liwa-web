import test from "node:test";
import assert from "node:assert/strict";
import { mergeSpans, plannedSeconds, plannedShare, productionSpans, stopInShift } from "../lib/planned-stops.ts";

const at = (s) => Date.parse(s);
const shift = (a, b) => ({ start: at(a), end: at(b) });

test("el turno se reparte alrededor de los paros", () => {
  assert.deepEqual(productionSpans({ start: 0, end: 100 }, [{ start: 40, end: 50 }, { start: 20, end: 30 }]),
    [{ start: 0, end: 20 }, { start: 30, end: 40 }, { start: 50, end: 100 }]);
  assert.deepEqual(productionSpans({ start: 0, end: 100 }, [{ start: 0, end: 10 }, { start: 90, end: 100 }]), [{ start: 10, end: 90 }]);
  assert.deepEqual(productionSpans({ start: 0, end: 100 }, [{ start: 0, end: 100 }]), []);
});
test("los paros seguidos se unen", () => {
  assert.deepEqual(mergeSpans([{ start: 5, end: 9 }, { start: 1, end: 5 }]), [{ start: 1, end: 9 }]);
});
test("en vivo, un paro no suma tiempo planificado", () => {
  const w = [{ start: 0, end: 60_000 }, { start: 120_000, end: 300_000 }];
  assert.equal(plannedSeconds(0, 90_000, w), 60);
  assert.equal(plannedSeconds(0, 180_000, w), 120);
  assert.equal(plannedSeconds(0, 90_000, []), 90);
});
test("el paro se coloca en hora de planta", () => {
  const s = stopInShift(shift("2027-01-20T05:00:00Z", "2027-01-20T13:00:00Z"), "10:00", "10:30", "Europe/Madrid");
  assert.deepEqual(s, shift("2027-01-20T09:00:00Z", "2027-01-20T09:30:00Z"));
});
test("en un turno de noche puede caer en el día siguiente o cruzar medianoche", () => {
  const night = shift("2027-01-20T21:00:00Z", "2027-01-21T05:00:00Z");
  assert.deepEqual(stopInShift(night, "02:00", "02:20", "Europe/Madrid"), shift("2027-01-21T01:00:00Z", "2027-01-21T01:20:00Z"));
  assert.deepEqual(stopInShift(night, "23:50", "00:10", "Europe/Madrid"), shift("2027-01-20T22:50:00Z", "2027-01-20T23:10:00Z"));
});
test("la noche del cambio de hora usa la hora nueva", () => {
  const night = shift("2027-03-27T21:00:00Z", "2027-03-28T04:00:00Z");
  assert.deepEqual(stopInShift(night, "04:00", "04:30", "Europe/Madrid"), shift("2027-03-28T02:00:00Z", "2027-03-28T02:30:00Z"));
  assert.equal(stopInShift(night, "02:10", "02:20", "Europe/Madrid"), null);
});
test("fuera del turno no cabe", () => {
  assert.equal(stopInShift(shift("2027-01-20T05:00:00Z", "2027-01-20T13:00:00Z"), "13:50", "14:10", "Europe/Madrid"), null);
});
test("un paro planificado se descuenta una sola vez", () => {
  const min = (a, b) => ({ start: a * 60_000, end: b * 60_000 });
  // Clasificado, sin nada en el calendario.
  assert.equal(plannedSeconds(0, 480 * 60_000, [], [min(60, 90)]), 450 * 60);
  // En el calendario (hueco 60-90) y además clasificado, algo más largo.
  assert.equal(plannedSeconds(0, 480 * 60_000, [min(0, 60), min(90, 480)], [min(58, 95)]), 443 * 60);
  // Dos registros del mismo rato.
  assert.equal(plannedSeconds(0, 480 * 60_000, [], [min(60, 90), min(70, 100)]), 440 * 60);
});
test("el peso del turno es su tiempo planificado", () => {
  assert.equal(plannedShare(28800, 28800, 28800), 28800);
  assert.equal(plannedShare(14400, 28800, 21600), 10800);
  assert.equal(plannedShare(28800, 28800, 0), 0);
  assert.equal(plannedShare(28800, 28800, null), 28800);
});
