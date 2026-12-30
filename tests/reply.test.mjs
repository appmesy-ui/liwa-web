import test from "node:test";
import assert from "node:assert/strict";
import { boldParts, parseReply } from "../lib/reply.ts";

test("títulos, párrafos y negritas", () => {
  assert.deepEqual(parseReply("## Resumen\n\nUna línea\ny su final.\n---\nOtra."), [
    { kind: "title", text: "Resumen" }, { kind: "text", text: "Una línea y su final." }, { kind: "text", text: "Otra." },
  ]);
  assert.deepEqual(boldParts("El **OEE** es 42 %"), ["El ", "OEE", " es 42 %"]);
  assert.deepEqual(boldParts("sin cerrar **OEE"), ["sin cerrar **OEE"]);
});
test("listas con números, con nivel y separadas por líneas en blanco", () => {
  const [list, ...rest] = parseReply("1. **Uno.** Detalle\n\n2. Dos\n   sigue\n  - dentro\n- suelto");
  assert.equal(rest.length, 0);
  assert.deepEqual(list.items, [
    { mark: "1", text: "**Uno.** Detalle", deep: false }, { mark: "2", text: "Dos sigue", deep: false },
    { mark: null, text: "dentro", deep: true }, { mark: null, text: "suelto", deep: false },
  ]);
});
test("tablas", () => {
  assert.deepEqual(parseReply("| Línea | OEE |\n|---|---:|\n| L1 | 42 % |"), [{ kind: "table", rows: [["Línea", "OEE"], ["L1", "42 %"]] }]);
});
