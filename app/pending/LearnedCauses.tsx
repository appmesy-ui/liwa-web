import { useCallback, useEffect, useState } from "react";
import p from "./pending.module.css";

type Rule = {
  id: string; said: string; cause_id: string; cause: string; plant: string | null;
  options: { id: string; name: string }[];
};

/** Lo que LIWA ha aprendido de los textos de las máquinas, para corregirlo u olvidarlo. */
export function LearnedCauses() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const j = await fetch("/api/machine-causes", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (j?.ok) setRules(j.rules);
    else setMessage({ ok: false, text: "No se han podido cargar las causas aprendidas." });
  }, []);
  useEffect(() => { load(); }, [load]);

  async function send(url: string, init: RequestInit, done: (j: any) => string) {
    setBusy(true);
    setMessage(null);
    const j = await fetch(url, init).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!j?.ok) return setMessage({ ok: false, text: j?.error ?? "No se ha podido guardar." });
    setEditing(null);
    setMessage({ ok: true, text: done(j) });
    await load();
  }

  const change = (r: Rule) => send("/api/machine-causes", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: r.id, taxonomy_node_id: choice }),
  }, (j) => `Causa cambiada${j.changed ? `, también en ${j.changed} ${j.changed === 1 ? "paro" : "paros"} con ese texto` : ""}.`);

  const forget = (r: Rule) => send(`/api/machine-causes?id=${encodeURIComponent(r.id)}`, { method: "DELETE" },
    () => `Olvidada. Los próximos paros con «${r.said}» quedarán pendientes; los ya clasificados no cambian.`);

  if (!rules.length && !message) return null;
  return (
    <section className={`${p.panel} ${p.learned}`} aria-labelledby="aprendidas">
      <h2 id="aprendidas">Causas aprendidas</h2>
      {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? p.saved : p.error}>{message.text}</p>}
      <ul>
        {rules.map((r) => (
          <li key={r.id}>
            <div>
              <b>{r.said}</b>
              {editing === r.id ? (
                <select aria-label={`Causa de «${r.said}»`} value={choice} onChange={(e) => setChoice(e.target.value)}>
                  {!r.options.some((o) => o.id === r.cause_id) && <option value={r.cause_id}>{r.cause}</option>}
                  {r.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              ) : <p>{r.cause}{r.plant && ` · ${r.plant}`}</p>}
            </div>
            {editing === r.id ? <>
              <button type="button" disabled={busy || choice === r.cause_id} onClick={() => change(r)}>Guardar</button>
              <button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancelar</button>
            </> : <>
              <button type="button" disabled={busy} onClick={() => { setChoice(r.cause_id); setEditing(r.id); }}>Cambiar</button>
              <button type="button" disabled={busy} onClick={() => forget(r)}>Olvidar</button>
            </>}
          </li>
        ))}
      </ul>
    </section>
  );
}
