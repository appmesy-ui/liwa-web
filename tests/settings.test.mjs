import test from "node:test";
import assert from "node:assert/strict";
import { addMonths, hoursLabel, monthDays, moveMachine, shiftMinutes } from "../lib/settings.ts";

test("duración de un turno, también si cruza la medianoche", () => {
  assert.deepEqual([shiftMinutes("06:00", "14:00"), shiftMinutes("22:00:00", "06:30:00"), shiftMinutes("06:00", "06:00")], [480, 510, 0]);
  assert.deepEqual([480, 510, 45].map(hoursLabel), ["8 h", "8 h 30 min", "45 min"]);
});
test("calendario de lunes a domingo", () => {
  assert.deepEqual([addMonths("2026-12", 1), addMonths("2026-01", -1)], ["2027-01", "2025-12"]);
  const days = monthDays("2026-12");
  assert.deepEqual([days.length, days[0], days[1], days.at(-1)], [32, null, "2026-12-01", "2026-12-31"]);
});
test("mover máquinas solo dentro de su línea y sin tocar la última", () => {
  const m = (id, line_id, is_line_output = false) => ({ id, line_id, is_line_output });
  const rows = [m("a", "1"), m("b", "1"), m("c", "1"), m("z", "1", true), m("d", "2")];
  const ids = (from, over) => moveMachine(rows, from, over).map((r) => r.id).join("");
  assert.deepEqual([ids("a", "c"), ids("c", "a"), ids("a", "z"), ids("z", "a"), ids("a", "d")], ["bcazd", "cabzd", "abczd", "abczd", "abczd"]);
});
