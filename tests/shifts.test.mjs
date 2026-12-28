import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as shifts from "../lib/shifts.ts";
import { addCalendarDays, parseCalendarDate } from "../lib/plant-time.ts";
import { stopTag } from "../lib/planned-stops.ts";

const { pickShift, repeatDates, templateInterval, instantInterval, overlaps } = shifts;
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";

const shift = (id, ...lines) => ({ shift_instance_id: id, shift_instance_lines: lines.map((line_id) => ({ line_id })) });

test("la producción va al turno de su línea y, si no hay, al de toda la planta", () => {
  assert.equal(pickShift([shift("planta"), shift("l1", "L1")], "L1").shift_instance_id, "l1");
  assert.equal(pickShift([shift("planta"), shift("l1", "L1")], "L2").shift_instance_id, "planta");
  assert.equal(pickShift([shift("l1", "L1")], "L2"), null);
  assert.equal(pickShift([shift("l1", "L1")], null), null);
});
test("repetir: solo los días elegidos, con ambos extremos incluidos", () => {
  assert.deepEqual(repeatDates("2026-12-31", "2027-01-05", [1, 2, 3, 4, 5]), ["2026-12-31", "2027-01-01", "2027-01-04", "2027-01-05"]);
  assert.deepEqual(repeatDates("2026-12-28", "2027-01-10", [7]), ["2027-01-03", "2027-01-10"]);
  for (const args of [["2026-12-31", "2027-12-31", [1]], ["2026-12-31", "2026-12-30", [1]], ["2026-12-31", "2027-01-05", []], ["2026-12-31", "2027-01-05", [8]]])
    assert.throws(() => repeatDates(...args));
});
test("los turnos seguidos no se pisan; los cruzados sí, también de noche", () => {
  const at = (day, a, b, ...l) => templateInterval(day, a, b, l);
  const night = at("2026-12-28", "22:00:00", "06:00:00");
  assert.equal(overlaps(night, at("2026-12-29", "06:00:00", "14:00:00")), false);
  assert.equal(overlaps(night, at("2026-12-29", "05:00:00", "13:00:00")), true);
  assert.equal(overlaps(at("2026-12-28", "06:00", "14:00", "L1"), at("2026-12-28", "06:00", "14:00", "L2")), false);
  assert.equal(overlaps(at("2026-12-28", "06:00", "14:00", "L1"), at("2026-12-28", "06:00", "14:00")), true);
});
test("un turno guardado se compara en la hora de su planta", () => {
  assert.deepEqual(
    instantInterval("2026-07-01T04:00:00Z", "2026-07-01T12:00:00Z", "Europe/Madrid", []),
    templateInterval("2026-07-01", "06:00:00", "14:00:00", []));
  assert.deepEqual(
    instantInterval("2026-07-01T11:00:00Z", "2026-07-01T19:00:00Z", "America/Panama", []),
    templateInterval("2026-07-01", "06:00:00", "14:00:00", []));
});

// Ruta de borrado: production(id) y events(id) llegan incrustados en cada turno.
function removal(found, { manager = true } = {}) {
  const deleted = [], stops = [];
  const db = { from() {
    let removing = false;
    const q = {
      select() { return q; }, eq() { return q; }, gte() { return q; }, order() { return q; }, limit() { return q; },
      delete() { removing = true; return q; },
      in(key, ids) { (key === "id" ? deleted : stops).push(...ids); return q; },
      maybeSingle: async () => ({ data: { id: "s1", plant_id: "p1", template_id: "t1", shift_date: "2026-12-28" }, error: null }),
      then: (resolve) => resolve(removing ? { error: null } : { data: found, error: null }),
    };
    return q;
  } };
  const clean = stripTypeScriptTypes(readFileSync("app/api/shifts/calendar/instances/route.ts", "utf8"), { mode: "strip" })
    .replace(/^import .*?;\s*$/gm, "").replace(/^export /gm, "");
  const env = {
    ...shifts, addCalendarDays, parseCalendarDate, stopTag,
    createClient: () => ({ schema: () => db }),
    NextResponse: { json: (body, opts) => ({ body, status: opts?.status ?? 200 }) },
    requireOrgManager: async () => (manager ? { ok: true, orgId: "o1" } : { ok: false, response: { status: 403 } }),
  };
  const DELETE = new Function(...Object.keys(env), clean + "\nreturn DELETE;")(...Object.values(env));
  return { deleted, stops, send: (body) => DELETE({ json: async () => body }) };
}
const row = (id, production = [], events = []) => ({ id, production, events });

test("un turno con producción o con paros no se elimina", async () => {
  for (const r of [row("s1", [{ id: "x" }]), row("s1", [], [{ id: "x" }])]) {
    const m = removal([r]);
    assert.equal((await m.send({ id: "s1" })).status, 409);
    assert.deepEqual(m.deleted, []);
  }
});
test("este y los siguientes: borra los vacíos y conserva los que tienen datos", async () => {
  const m = removal([row("s1"), row("s2", [{ id: "x" }]), row("s3")]);
  const { body } = await m.send({ id: "s1", following: true });
  assert.deepEqual([body.deleted, body.kept, m.deleted], [2, 1, ["s1", "s3"]]);
  assert.deepEqual(m.stops, ["turno:s1", "turno:s3"]);
});
test("sin permiso no se elimina nada", async () => {
  const m = removal([row("s1")], { manager: false });
  assert.equal((await m.send({ id: "s1" })).status, 403);
  assert.deepEqual(m.deleted, []);
});
