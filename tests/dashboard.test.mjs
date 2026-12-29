import test from "node:test";
import assert from "node:assert/strict";
import { level, pct, totals, trend } from "../lib/dashboard.ts";

const row = (o) => ({ line_code: "L1", planned_runtime_sec: 100, availability: 0.737, performance: 0.899, quality: 0.997, oee: 0.66, ...o });

test("una línea: el OEE es el producto de los tres", () => {
  const t = totals([row()]);
  assert.equal(pct(t.oee), "66,1");
});
test("varias líneas pesan por su tiempo planificado", () => {
  const t = totals([row({ availability: 1 }), row({ availability: 0.5, planned_runtime_sec: 300 })]);
  assert.equal(t.availability, 0.625);
});
test("sin datos no se inventa un cero", () => {
  assert.equal(totals([]), null);
});
test("una línea parada todo el periodo cuenta como cero, no como sin datos", () => {
  const t = totals([row({ availability: null, oee: null })]);
  assert.equal(t.oee, 0);
});
test("los cortes de nivel no cambian", () => {
  assert.deepEqual([0.59, 0.6, 0.75, 0.85, 0.95].map((v) => level(v).label), ["Crítico", "Atención", "En mejora", "Objetivo", "Óptimo"]);
});
test("un solo periodo no es una tendencia", () => {
  assert.equal(trend([0.7]), null);
  assert.equal(trend([0.7, 0.7]), 0);
  assert.equal(pct(trend([0.7, 0.72]) / 100), "2,0");
});
