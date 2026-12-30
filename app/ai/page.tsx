"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, KeyboardEvent, ReactNode, useEffect, useRef, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import Picker, { Option } from "@/components/Picker";
import Screen from "@/components/Screen";
import s from "@/app/dashboard/dashboard.module.css";
import { daysLabel } from "@/lib/days";
import { RANGES, Range, periodOf, rangeOf } from "@/lib/ranges";
import { boldParts, parseReply } from "@/lib/reply";
import a from "./ai.module.css";

type Message = { role: "user" | "assistant"; content: string };

const IDEAS = [
  ["Resumen del día", "Dame un resumen del rendimiento de la planta en este rango."],
  ["Qué ha parado más", "¿Qué paros han quitado más tiempo productivo?"],
  ["Línea más baja", "¿Qué línea tiene el OEE más bajo y cuál es la causa principal?"],
  ["Qué mejorar esta semana", "Dame 3 acciones concretas para mejorar el OEE esta semana, priorizadas por impacto."],
] as const;

const Orb = ({ small, busy }: { small?: boolean; busy?: boolean }) => (
  <div className={a.orb} data-small={small} data-busy={busy} aria-hidden="true"><span><b>IA</b></span></div>
);

const rich = (text: string): ReactNode => boldParts(text).map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x));

function Reply({ text }: { text: string }) {
  return (
    <div className={a.text}>
      {parseReply(text).map((x, i) =>
        x.kind === "title" ? <h2 key={i}>{x.text}</h2>
        : x.kind === "text" ? <p key={i}>{rich(x.text)}</p>
        : x.kind === "list" ? <ul key={i}>{x.items.map((y, j) => <li key={j} data-deep={y.deep}><i>{y.mark ?? "•"}</i><span>{rich(y.text)}</span></li>)}</ul>
        : <div key={i} className={a.table}><table><tbody>{x.rows.map((row, j) => <tr key={j}>{row.map((cell, k) => <td key={k}>{rich(cell)}</td>)}</tr>)}</tbody></table></div>)}
    </div>
  );
}

export default function AiPage() {
  const params = useSearchParams();
  const [period, setPeriod] = useState(() => {
    const from = params.get("from"), to = params.get("to");
    return from && to && Date.parse(from) < Date.parse(to) ? { from, to } : periodOf("24h");
  });
  const [plant, setPlant] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const thread = useRef<HTMLDivElement>(null);
  const range = rangeOf(period);

  useEffect(() => {
    (createClientComponentClient() as any).schema("liwa").from("plants").select("name").limit(2)
      .then(({ data }: { data: { name: string }[] | null }) => setPlant(data?.length === 1 ? data[0].name : null));
  }, []);

  // La última pregunta sube arriba, para leer la respuesta desde el principio.
  const asked = messages.findLastIndex((m) => m.role === "user");
  useEffect(() => {
    const box = thread.current, question = box?.querySelector<HTMLElement>(`[data-at="${asked}"]`);
    if (box && question) box.scrollTo({ top: question.offsetTop - 8, behavior: "smooth" });
  }, [asked, busy]);

  async function ask(history: Message[]) {
    setMessages(history);
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, time_range: period }),
      });
      if (res.status === 401) return window.location.assign("/signin?next=/ai");
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      setMessages([...history, { role: "assistant", content: json.reply }]);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const send = (text: string) => {
    if (!text.trim() || busy) return;
    setDraft("");
    // Una pregunta que falló se cambia por la nueva
    ask([...(failed ? messages.slice(0, -1) : messages), { role: "user", content: text.trim() }]);
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send(draft);
  };

  const used = new Set(messages.map((m) => m.content));
  const ideas = (list: readonly (readonly [string, string])[]) => (
    <div className={a.ideas}>{list.map(([label, question]) => <button key={label} type="button" onClick={() => send(question)}>{label}</button>)}</div>
  );

  return (
    <Screen current="/ai" className={a.screen}>
      <div className={s.top}>
        <div className={s.place}><h1>IA</h1>{plant && <span className={s.soft}>{plant}</span>}</div>
        <div className={s.actions}>
          <Picker label={range ? RANGES[range].long : daysLabel({ from: period.from.slice(0, 10), to: period.to.slice(0, 10) })} name="Fechas">
            {(close) => (Object.keys(RANGES) as Range[]).map((r) => (
              <Option key={r} on={r === range} onClick={() => { setPeriod(periodOf(r)); close(); }}>{RANGES[r].long}</Option>
            ))}
          </Picker>
        </div>
      </div>

      {!messages.length ? (
        <div className={a.start}><Orb /><h2>¿Qué quieres saber?</h2>{ideas(IDEAS)}</div>
      ) : (
        <div className={a.thread} ref={thread} aria-live="polite" aria-busy={busy}>
          {messages.map((m, i) => m.role === "user"
            ? <p key={i} data-at={i} className={a.question}>{m.content}</p>
            : <div key={i} className={a.answer}><Orb small /><Reply text={m.content} /></div>)}
          {busy && <div className={a.answer}><Orb small busy /><p className={a.wait}>Mirando los datos…</p></div>}
          {failed && (
            <div className={a.answer}><Orb small /><p role="alert" className={a.error}>No he podido responder. <button type="button" onClick={() => ask(messages)}>Reintentar</button></p></div>
          )}
          {!busy && !failed && ideas(IDEAS.filter(([, q]) => !used.has(q)))}
        </div>
      )}

      <form className={a.ask} onSubmit={(e: FormEvent) => { e.preventDefault(); send(draft); }}>
        <textarea rows={1} value={draft} maxLength={4000} aria-label="Tu pregunta" placeholder="Pregunta sobre tu planta" onChange={(e) => setDraft(e.target.value)} onKeyDown={keys} />
        <button type="submit" aria-label="Enviar" disabled={busy || !draft.trim()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17V3M4 9l6-6 6 6" /></svg></button>
      </form>
    </Screen>
  );
}
