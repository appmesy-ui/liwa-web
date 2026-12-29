"use client";

import { useEffect, useState } from "react";

type Rule = {
  id: string; said: string; cause_id: string; cause: string; plant: string | null;
  options: { id: string; name: string }[];
};

const BUTTON = "rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50";

/** Lo que LIWA ha aprendido de los textos de las máquinas, para corregirlo u olvidarlo. */
export function LearnedCauses() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const j = await fetch("/api/machine-causes", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (j?.ok) setRules(j.rules);
    else setMessage({ ok: false, text: j?.error ?? "No se ha podido leer lo aprendido." });
  }
  useEffect(() => { load(); }, []);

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

  const forget = (r: Rule) => send(`/api/machine-causes?id=${r.id}`, { method: "DELETE" },
    () => `Olvidado. Los próximos paros con «${r.said}» quedarán pendientes; los ya clasificados no cambian.`);

  if (!rules.length && !message) return null;
  return (
    <section aria-labelledby="aprendido" className="mt-10">
      <h2 id="aprendido" className="text-lg font-semibold">Lo que LIWA ha aprendido</h2>
      <p className="mt-1 text-sm text-slate-400">
        Cuando una máquina manda uno de estos textos, LIWA pone la causa sola. Al cambiarla se corrigen también los paros que la tenían.
      </p>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`mt-3 text-sm ${message.ok ? "text-emerald-300" : "text-rose-300"}`}>
          {message.text}
        </p>
      )}
      <ul className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10 bg-slate-900/50">
        {rules.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="break-words font-medium">«{r.said}»</p>
              {editing !== r.id && <p className="text-sm text-slate-400">{r.cause}{r.plant && ` · ${r.plant}`}</p>}
            </div>
            {editing === r.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Causa de «${r.said}»`}
                  className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 sm:w-72"
                  value={choice} onChange={(e) => setChoice(e.target.value)}
                >
                  {r.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <button className="liwa-primary text-sm" disabled={busy || choice === r.cause_id} onClick={() => change(r)}>Guardar</button>
                <button className={BUTTON} disabled={busy} onClick={() => setEditing(null)}>Cancelar</button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button className={BUTTON} disabled={busy} onClick={() => { setChoice(r.cause_id); setEditing(r.id); }}>Cambiar</button>
                <button className={BUTTON} disabled={busy} onClick={() => forget(r)}>Olvidar</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
