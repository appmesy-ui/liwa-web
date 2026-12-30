import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { plainText, teachable } from "../lib/machine-cause.ts";

const stop = {
  id: "e1", plant_id: "p1", taxonomy_node_id: "c1", classified_at: "2026-12-30T12:00:00.123456+00:00",
  notes: "Avería de la válvula", source: "auto", startup_gap: false, duration_s: 600, is_planned: false,
};
const rule = { id: "r1", taught_at: "2026-12-30T12:00:05.654321+00:00" };

/** Una base de mentira: apunta cada consulta con sus filtros y contesta lo que diga `reply`. */
function load({ signedIn = true, reply = () => ({}) } = {}) {
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: "u1" } : null } }) },
    schema: () => ({
      rpc: async (name, args) => { calls.push({ op: "rpc", name, args }); return { error: null }; },
      from: (table) => {
        const call = { table, op: "select", where: {} };
        const done = async () => { calls.push(call); return { data: null, error: null, ...reply(call) }; };
        const q = { maybeSingle: done, then: (ok, ko) => done().then(ok, ko), select: () => q, limit: () => q };
        for (const op of ["update", "delete"]) q[op] = (values) => { Object.assign(call, { op, values }); return q; };
        for (const f of ["eq", "neq", "gte", "is"]) q[f] = (k, v) => { call.where[`${f} ${k}`] = v; return q; };
        return q;
      },
    }),
  };
  const src = stripTypeScriptTypes(readFileSync("app/api/tablet/stops/[id]/route.ts", "utf8"), { mode: "strip" })
    .replace(/^import .*?;\s*$/gm, "").replace(/^export /gm, "");
  const NextResponse = { json: (body, o) => ({ body, status: o?.status ?? 200 }) };
  const route = new Function("createRouteHandlerClient", "cookies", "NextResponse", "plainText", "teachable",
    `${src}\nreturn { POST, PUT, DELETE };`)(() => client, () => ({}), NextResponse, plainText, teachable);
  const call = (method, body) => route[method]({ json: async () => body }, { params: Promise.resolve({ id: "e1" }) });
  return { call, calls };
}
const same = [{ ...stop, id: "e2", notes: "averia de la valvula" }, { ...stop, id: "e3", notes: "Otra cosa" }];
const world = (rules, own = stop) => ({ table, op, where }) => {
  if (table === "machine_cause_rules") return { data: op === "delete" ? null : "eq taught_by" in where ? rules[0] ?? null : rules };
  return { data: where["eq status"] === "pending" && op === "select" ? same : own };
};

test("al apuntar se ofrece recordar, pero no se recuerda nada solo", async () => {
  const { call, calls } = load({ reply: world([]) });
  const r = await call("POST", { taxonomy_node_id: "c1", remember: true });
  assert.deepEqual(r.body, { ok: true, remember: { said: "Avería de la válvula", others: 1 } });
  assert.ok(!calls.some((c) => c.op === "rpc"));
});

test("no se ofrece si la máquina no dice nada, la causa es planificada o el texto ya está aprendido", async () => {
  for (const [rules, own] of [[[], { ...stop, notes: "Paro sin causa" }], [[], { ...stop, is_planned: true }], [[rule], stop]]) {
    assert.equal((await load({ reply: world(rules, own) }).call("POST", { taxonomy_node_id: "c1" })).body.remember, null);
  }
});

test("recordar enseña el texto de la máquina con la causa apuntada", async () => {
  const { call, calls } = load({ reply: world([]) });
  assert.equal((await call("PUT", { remember: true })).status, 200);
  assert.deepEqual(calls.at(-1).args, { p_plant_id: "p1", p_said: "Avería de la válvula", p_taxonomy_node_id: "c1" });
  assert.equal(calls[0].where["eq classified_by"], "u1");
});

test("apagarlo o deshacer olvida solo lo que se acaba de enseñar con ese paro", async () => {
  for (const [method, body] of [["PUT", { remember: false }], ["DELETE"]]) {
    const { call, calls } = load({ reply: world([rule]) });
    assert.equal((await call(method, body)).status, 200);
    const asked = calls.find((c) => c.table === "machine_cause_rules" && c.op === "select");
    assert.equal(asked.where["eq taught_by"], "u1");
    assert.equal(asked.where["gte taught_at"], stop.classified_at);
    const back = calls.find((c) => c.op === "update" && "eq classified_at" in c.where);
    assert.equal(back.where["eq classified_at"], rule.taught_at);
    assert.equal(back.where["is classified_by"], null);
    assert.equal(back.values.status, "pending");
    assert.equal(calls.find((c) => c.op === "delete").where["eq id"], "r1");
  }
});

test("deshacer sin haber recordado no toca las reglas ni otros paros", async () => {
  const { call, calls } = load({ reply: world([]) });
  assert.equal((await call("DELETE")).status, 200);
  assert.ok(!calls.some((c) => c.op === "delete"));
  assert.equal(calls.filter((c) => c.op === "update").length, 1);
});

test("sin sesión, o con un paro que no es suyo o ya es viejo, no se recuerda", async () => {
  assert.equal((await load({ signedIn: false }).call("PUT", { remember: true })).status, 401);
  assert.equal((await load().call("PUT", { remember: true })).status, 409);
  assert.equal((await load().call("PUT", {})).status, 400);
});
