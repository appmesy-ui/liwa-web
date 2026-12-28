import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { pickShift } from "../lib/shifts.ts";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";

const clean = stripTypeScriptTypes(readFileSync("app/api/events/ingest/route.ts", "utf8"), { mode: "strip" })
  .replace(/^import .*?;\s*$/gm, "").replace(/^export /gm, "");

const stop = {
  org_id: "o1", plant_id: "p1", machine_code: "M1",
  started_at: "2026-12-23T12:00:00Z", ended_at: "2026-12-23T12:10:00Z",
};

// Imita la clave única de la base: misma máquina y mismo inicio.
function load(orgIds = ["o1"]) {
  const rows = [];
  const db = { from() {
    const f = {};
    const q = {
      select() { return q; }, eq(k, v) { f[k] = v; return q; }, in() { return q; }, lte() { return q; }, gt() { return q; },
      order: async () => ({ error: null, data: [{ shift_instance_id: "s1", shift_instance_lines: [] }] }),
      limit: async () => ({ error: null, data: [{ id: "m1", line_id: "l1" }] }),
      maybeSingle: async () => ({ error: null, data: rows.find((r) => r.machine_id === f.machine_id && r.started_at === f.started_at) ?? null }),
      insert: async (row) => {
        if (rows.some((r) => r.machine_id === row.machine_id && r.started_at === row.started_at)) return { error: { code: "23505" } };
        rows.push(row);
        return { error: null };
      },
    };
    return q;
  } };
  const POST = new Function("pickShift", "createClient", "NextResponse", "requireIngestOrgs", clean + "\nreturn POST;")(
    pickShift, () => db, { json: (body) => body }, async () => ({ ok: true, orgIds }));
  return { rows, send: (body) => POST({ json: async () => body }) };
}

test("un paro reenviado se confirma sin duplicarse", async () => {
  const { rows, send } = load();
  assert.equal((await send(stop)).inserted, 1);
  const again = await send(stop);
  assert.deepEqual([again.ok, again.inserted, again.duplicates], [true, 0, 1]);
  assert.equal(rows.length, 1);
});
test("mismo inicio con otro final: conflicto y se conserva el original", async () => {
  const { rows, send } = load();
  await send(stop);
  const other = await send({ ...stop, ended_at: "2026-12-23T12:20:00Z" });
  assert.deepEqual([other.ok, other.conflicts], [false, 1]);
  assert.equal(rows[0].ended_at, "2026-12-23T12:10:00.000Z");
});
test("paros de otra empresa se rechazan", async () => {
  const { rows, send } = load(["o2"]);
  assert.equal((await send(stop)).ok, false);
  assert.equal(rows.length, 0);
});
