import test from "node:test";
import assert from "node:assert/strict";
import { duration, groupByLine } from "../lib/live-view.ts";
import { byLinePlace } from "../lib/line-output.ts";

test("duraciones cortas y legibles", () => {
  assert.deepEqual([0, 7, 60, 125, 3600, 7740, 28800].map(duration), ["0 s", "7 s", "1 min", "2 min 5 s", "1 h", "2 h 9 min", "8 h"]);
});
test("las máquinas siguen el orden elegido, sin puesto van detrás y la última cierra", () => {
  const m = (code, line_position = null, is_output = false) => ({ code, line_position, is_output });
  const codes = (list) => list.sort(byLinePlace).map((x) => x.code);
  assert.deepEqual(codes([m("EMP", 4), m("ETI", 3), m("LLE", 1), m("PAL", 1, true), m("NUEVA"), m("TAP", 2)]), ["LLE", "TAP", "ETI", "EMP", "NUEVA", "PAL"]);
  assert.deepEqual(codes([m("B"), m("PAL", null, true), m("Z"), m("A")]), ["A", "B", "Z", "PAL"]);
});
test("agrupa por línea sin perder el orden", () => {
  const g = groupByLine([{ id: 1, line_code: "L1" }, { id: 2, line_code: "L2" }, { id: 3, line_code: "L1" }, { id: 4, line_code: null }]);
  assert.deepEqual(g.map(([line, list]) => [line, list.map((x) => x.id)]), [["L1", [1, 3]], ["L2", [2]], [null, [4]]]);
});
