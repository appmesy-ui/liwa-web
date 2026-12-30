/** La IA contesta en Markdown. De ahí solo se usan títulos, listas, tablas, párrafos y negritas. */
export type Block =
  | { kind: "title"; text: string }
  | { kind: "text"; text: string }
  | { kind: "list"; items: { mark: string | null; text: string; deep: boolean }[] }
  | { kind: "table"; rows: string[][] };

export function parseReply(reply: string): Block[] {
  const out: Block[] = [];
  let open = false; // la línea anterior sigue el mismo párrafo
  for (const line of reply.split(/\r?\n/)) {
    const text = line.trim();
    const last = out.at(-1);
    const item = /^(\s*)(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
    const title = /^#{1,6}\s+(.*?)\s*#*$/.exec(text);
    if (!text || /^([-*_])\1{2,}$/.test(text)) { open = false; continue; }
    if (title) out.push({ kind: "title", text: title[1].replace(/\*\*/g, "") });
    else if (item) {
      const entry = { mark: item[2] ?? null, text: item[3], deep: item[1].length > 1 };
      if (last?.kind === "list") last.items.push(entry);
      else out.push({ kind: "list", items: [entry] });
    } else if (/^\|.*\|$/.test(text)) {
      const cells = text.slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      if (last?.kind === "table") last.rows.push(cells);
      else out.push({ kind: "table", rows: [cells] });
    } else if (last?.kind === "list" && /^\s{2,}/.test(line)) last.items.at(-1)!.text += ` ${text}`;
    else if (open && last?.kind === "text") last.text += ` ${text}`;
    else { out.push({ kind: "text", text }); open = true; continue; }
    open = false;
  }
  return out;
}

/** Trozos de una frase: los impares van en negrita. */
export const boldParts = (text: string) => text.split(/\*\*(.+?)\*\*/g);
