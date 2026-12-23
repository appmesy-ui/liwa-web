import test from "node:test";
import assert from "node:assert/strict";
import {
  plantDayRange, parseCalendarDate, calendarDays, addCalendarDays,
  plantCalendarDate, requirePlantTimezone, formatPlantClock, formatCalendarDate, formatPlantDateTime,
} from "../lib/plant-time.ts";

const cases = [
  ["Madrid invierno","2026-01-15","Europe/Madrid","2026-01-14T23:00:00.000Z","2026-01-15T23:00:00.000Z",24],
  ["Madrid verano","2026-07-15","Europe/Madrid","2026-07-14T22:00:00.000Z","2026-07-15T22:00:00.000Z",24],
  ["Panamá","2026-07-15","America/Panama","2026-07-15T05:00:00.000Z","2026-07-16T05:00:00.000Z",24],
  ["Madrid cambio marzo","2026-03-29","Europe/Madrid","2026-03-28T23:00:00.000Z","2026-03-29T22:00:00.000Z",23],
  ["Madrid cambio octubre","2026-10-25","Europe/Madrid","2026-10-24T22:00:00.000Z","2026-10-25T23:00:00.000Z",25],
];
for (const [label, day, zone, expectedStart, expectedEnd, hours] of cases) {
  test(label, () => {
    const { fromIso, toExclusiveIso } = plantDayRange(day, day, zone);
    assert.equal(fromIso, expectedStart);
    assert.equal(toExclusiveIso, expectedEnd);
    assert.equal((Date.parse(toExclusiveIso) - Date.parse(fromIso)) / 3600000, hours);
    assert.notEqual(plantCalendarDate(Date.parse(fromIso) - 1, zone), day);
    assert.equal(plantCalendarDate(fromIso, zone), day);
    assert.equal(plantCalendarDate(Date.parse(toExclusiveIso) - 1, zone), day);
    assert.notEqual(plantCalendarDate(toExclusiveIso, zone), day);
  });
}
test("rango local inclusivo atraviesa DST", () => {
  const { fromIso, toExclusiveIso } = plantDayRange("2026-03-28","2026-03-30","Europe/Madrid");
  assert.equal((Date.parse(toExclusiveIso)-Date.parse(fromIso))/3600000,71);
});
test("calendario civil no depende del huso del navegador", () => {
  assert.deepEqual(calendarDays("2026-03-28","2026-03-30"),["2026-03-28","2026-03-29","2026-03-30"]);
  assert.deepEqual(calendarDays("2026-10-24","2026-10-26"),["2026-10-24","2026-10-25","2026-10-26"]);
  assert.equal(addCalendarDays("2026-12-31",1),"2027-01-01");
  assert.equal(addCalendarDays("2028-02-28",1),"2028-02-29");
  assert.match(formatCalendarDate("2026-03-29"),/^29\/3\/26$/);
});
test("fecha y reloj del turno se muestran en Madrid/Panamá", () => {
  assert.equal(formatPlantClock("2026-01-15T05:00:00Z","Europe/Madrid"),"06:00");
  assert.equal(formatPlantClock("2026-07-15T04:00:00Z","Europe/Madrid"),"06:00");
  assert.equal(formatPlantClock("2026-07-15T11:00:00Z","America/Panama"),"06:00");
  assert.equal(formatPlantClock("2026-03-28T21:00:00Z","Europe/Madrid"),"22:00");
  assert.equal(formatPlantClock("2026-03-29T04:00:00Z","Europe/Madrid"),"06:00");
  assert.equal(plantCalendarDate("2026-03-29T04:00:00Z","Europe/Madrid"),"2026-03-29");
  assert.notEqual(formatPlantDateTime("2026-10-25T00:30:00Z","Europe/Madrid"),formatPlantDateTime("2026-10-25T01:30:00Z","Europe/Madrid"));
});
test("fechas y zonas inválidas no se reinterpretan", () => {
  assert.throws(() => parseCalendarDate("2026-02-30"));
  assert.throws(() => plantDayRange("2026-03-30","2026-03-29","Europe/Madrid"));
  assert.throws(() => requirePlantTimezone(null));
  assert.throws(() => requirePlantTimezone("MadridFake"));
  assert.throws(() => calendarDays("2026-01-01","2027-02-01"));
});
