import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const clean = stripTypeScriptTypes(readFileSync("lib/auth/next-path.ts", "utf8"), { mode: "strip" }).replace(/^export /gm, "");
const safeNext = new Function(clean + "\nreturn safeNext;")();

test("el destino tras entrar solo puede ser una ruta de LIWA", () => {
  assert.equal(safeNext("/invite/abc"), "/invite/abc");
  for (const bad of [null, "", "https://otra.web", "//otra.web", "/\\otra.web", "javascript:alert(1)"]) {
    assert.equal(safeNext(bad), "/dashboard");
  }
});
