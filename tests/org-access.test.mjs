import test from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const clean = stripTypeScriptTypes(readFileSync("lib/auth/org-access.ts", "utf8"), { mode: "strip" })
  .replace(/^import .*?;\s*$/gm, "").replace(/^export /gm, "");

function load({ user = { id: "u1" }, members = [], plants = [], can = {} } = {}) {
  const q = { select() { return q; }, eq() { return q; }, order: async () => ({ data: members, error: null }),
    then(resolve) { resolve({ data: plants, error: null }); } };
  const client = { rpc: async (name, args) => ({ data: can[name]?.(args) ?? false, error: null }), auth: { getUser: async () => ({ data: { user }, error: null }) }, schema() { return this; }, from() { return q; } };
  return new Function("createHash", "timingSafeEqual", "cookies", "NextResponse", "createRouteHandlerClient",
    clean + "\nreturn { requireOrg, requireOrgManager, requireIngestOrgs };")(
    crypto.createHash, crypto.timingSafeEqual, () => ({}),
    { json: (body, opts) => ({ body, status: opts?.status ?? 200 }) }, () => client);
}
const req = (auth) => ({ headers: { get: () => auth ?? null } });
const active = (org_id) => ({ org_id, status: "active" });

test("sin sesión: 401", async () => {
  assert.equal((await load({ user: null }).requireOrg()).response.status, 401);
});
test("miembro inactivo o de otra organización: 403", async () => {
  assert.equal((await load({ members: [{ org_id: "o1", status: "invited" }] }).requireOrg()).response.status, 403);
  assert.equal((await load({ members: [active("o1")] }).requireOrg("o2")).response.status, 403);
});
test("miembro activo: su organización", async () => {
  assert.equal((await load({ members: [active("o1")] }).requireOrg()).orgId, "o1");
});
test("configurar: administrador o responsable de planta, nunca solo lectura", async () => {
  const members = [active("o1")], plants = [{ id: "p1" }];
  assert.equal((await load({ members, plants }).requireOrgManager()).response.status, 403);
  assert.equal((await load({ members, plants, can: { is_admin_of: (a) => a.p_org === "o1" } }).requireOrgManager()).orgId, "o1");
  assert.equal((await load({ members, plants, can: { has_plant_role: (a) => a.p_plant === "p1" } }).requireOrgManager()).orgId, "o1");
});
test("token de ingesta: solo su organización; rechaza erróneos y cortos", async () => {
  const token = "x".repeat(32);
  process.env.LIWA_INGEST_TOKENS = JSON.stringify({ o1: token, o2: "y".repeat(32), o3: "corto" });
  const { requireIngestOrgs } = load();
  assert.deepEqual((await requireIngestOrgs(req(`Bearer ${token}`))).orgIds, ["o1"]);
  assert.equal((await requireIngestOrgs(req("Bearer incorrecto"))).response.status, 401);
  assert.equal((await requireIngestOrgs(req("Bearer corto"))).response.status, 401);
  delete process.env.LIWA_INGEST_TOKENS;
});
