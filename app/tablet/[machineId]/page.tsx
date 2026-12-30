"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { clock, minutes, stopToAsk } from "@/lib/tablet";
import type { TabletCause, TabletData, TabletStop } from "@/lib/tablet";
import type { MachineState } from "@/lib/live-machines";
import { Logo } from "../Logo";
import s from "../tablet.module.css";

const REFRESH_MS = 5_000;
const OFFLINE_MS = 30_000;
const DONE_MS = 6_000;
const LIST_IDLE_MS = 90_000;

const LABEL: Record<MachineState, string> = {
  run: "En marcha", stop: "Parada", stale: "Sin datos", waiting: "Esperando datos", no_shift: "Sin turno",
};
type Answer = { stop: TabletStop; cause: TabletCause; causes: NonNullable<TabletData["causes"]>; saved: boolean };

export default function TabletPage() {
  const { machineId } = useParams<{ machineId: string }>();
  const [data, setData] = useState<TabletData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [skipped, setSkipped] = useState<string[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [listing, setListing] = useState(false);
  const [opened, setOpened] = useState<string | null>(null); // el paro elegido en la lista
  const [more, setMore] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const lastOk = useRef(Date.now());
  const drift = useRef(0); // el reloj de la tablet puede no ir en hora
  const busy = useRef(false);
  const withList = useRef(false);
  const version = useRef(0); // sube al guardar: una lectura empezada antes ya no vale
  const skipKey = `liwa_tablet_skip_${machineId}`;

  const load = useCallback(async (force?: unknown) => {
    if ((busy.current && force !== true) || document.hidden) return;
    busy.current = true;
    const started = version.current;
    try {
      const res = await fetch(`/api/tablet/${machineId}${withList.current ? "?list" : ""}`, { cache: "no-store" });
      const json = await res.json();
      setNeedsLogin(res.status === 401);
      if (!json.ok) {
        if (res.status === 404) setProblem(json.error);
        return;
      }
      lastOk.current = Date.now();
      drift.current = Date.parse(json.now) - Date.now();
      if (started === version.current) setData(json);
      setProblem(null);
    } catch {
      // Sin red: se sigue enseñando lo último y, si dura, se avisa.
    } finally {
      busy.current = false;
      setOffline(Date.now() - lastOk.current > OFFLINE_MS);
    }
  }, [machineId]);

  useEffect(() => {
    try { setSkipped(JSON.parse(localStorage.getItem(skipKey) ?? "[]")); } catch {}
    load();
    const refresh = setInterval(load, REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(refresh);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", load);
    };
  }, [load, skipKey]);

  // La pantalla no se apaga mientras la tablet esté puesta aquí.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const keep = async () => {
      if (document.hidden) return;
      try { lock = await (navigator as any).wakeLock?.request("screen"); } catch {}
    };
    keep();
    document.addEventListener("visibilitychange", keep);
    return () => {
      document.removeEventListener("visibilitychange", keep);
      lock?.release().catch(() => {});
    };
  }, []);

  const show = useCallback((open: boolean) => {
    withList.current = open;
    setListing(open);
    setOpened(null);
    if (open) load(true);
  }, [load]);
  // La lista se cierra sola: la pantalla que se ve de lejos es la del estado.
  useEffect(() => {
    if (!listing) return;
    let t = setTimeout(() => show(false), LIST_IDLE_MS);
    const again = () => { clearTimeout(t); t = setTimeout(() => show(false), LIST_IDLE_MS); };
    document.addEventListener("pointerdown", again);
    document.addEventListener("scroll", again, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener("pointerdown", again);
      document.removeEventListener("scroll", again, true);
    };
  }, [listing, show]);

  // Con la lista abierta no se pregunta por otro paro: se contesta el que se toca.
  const stop = !data || answer ? null
    : listing ? data.stops.find((p) => p.id === opened && p.ask) ?? null
    : stopToAsk(data.pending, asking, skipped);
  useEffect(() => { if (stop && stop.id !== asking) { setAsking(stop.id); setMore(false); setNotice(null); } }, [stop, asking]);

  // «Apuntado» se quita solo.
  useEffect(() => {
    if (!answer?.saved) return;
    const t = setTimeout(() => setAnswer(null), DONE_MS);
    return () => clearTimeout(t);
  }, [answer]);

  const skip = useCallback((...ids: string[]) => {
    setSkipped((prev) => {
      const next = [...prev, ...ids].slice(-50);
      try { localStorage.setItem(skipKey, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [skipKey]);

  // Al inicio se va de verdad: si quedan paros por contestar, esperan en la lista.
  function home() {
    skip(...(data?.pending ?? []).map((p) => p.id));
    setAnswer(null);
    show(false);
  }

  const forget = (id: string, cause: string | null) =>
    setData((d) => d && {
      ...d, pending: d.pending.filter((p) => p.id !== id),
      stops: d.stops.map((p) => (p.id === id ? { ...p, cause, ask: false } : p)),
    });

  async function choose(cause: TabletCause) {
    if (!stop || !data?.causes) return;
    setNotice(null);
    setAnswer({ stop, cause, causes: data.causes, saved: false });
    version.current++;
    try {
      const res = await fetch(`/api/tablet/stops/${stop.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taxonomy_node_id: cause.id }),
      });
      version.current++;
      if (res.ok) {
        forget(stop.id, cause.name);
        setOpened(null);
        setAnswer((a) => a && { ...a, saved: true });
        load();
        return;
      }
      if (res.status === 409) { forget(stop.id, null); load(true); }
      const json = await res.json().catch(() => null);
      setNotice(json?.error ?? "No se ha podido guardar.");
    } catch {
      setNotice("Sin conexión. Vuelve a tocar la causa.");
    }
    setAnswer(null);
  }

  async function undo() {
    if (!answer) return;
    const { stop: back } = answer;
    version.current++;
    try {
      const res = await fetch(`/api/tablet/stops/${back.id}`, { method: "DELETE" });
      version.current++;
      if (!res.ok) throw new Error();
      setData((d) => d && { ...d, causes: d.causes ?? answer.causes, pending: [back, ...d.pending.filter((p) => p.id !== back.id)],
        stops: d.stops.map((p) => (p.id === back.id ? { ...p, cause: null, ask: true } : p)) });
      setAsking(back.id);
      if (listing) setOpened(back.id);
      setMore(false);
      setAnswer(null);
    } catch {
      setNotice("No se ha podido deshacer.");
    }
  }

  const at = (iso: string) => new Intl.DateTimeFormat("es-ES", {
    timeZone: data?.timezone || undefined, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(iso));

  if (needsLogin) return (
    <Plain title="Hay que iniciar sesión.">
      <a className={s.link} href={`/signin?next=/tablet/${machineId}`}>Iniciar sesión</a>
    </Plain>
  );
  if (problem) return <Plain title={problem}><a className={s.link} href="/tablet">Elegir máquina</a></Plain>;
  if (!data) return offline ? <Plain title="Sin conexión." /> : <div aria-busy="true" />;

  const state = offline ? "stale" : data.state;
  const status = (text = offline ? "Sin conexión" : LABEL[data.state]) => (
    <div>
      <div className={s.machine}>{data.machine.name}</div>
      <div className={s.status} data-state={state}><i />{text}</div>
    </div>
  );

  // ===== Pregunta y respuesta =====
  const shown = answer?.stop ?? stop;
  const causes = answer?.causes ?? data.causes;
  if (shown && causes) {
    const picked = answer?.cause.id;
    const inOthers = !!picked && !causes.buttons.some((c) => c.id === picked);
    const list = more || inOthers ? causes.others : causes.buttons;
    const span = `de ${at(shown.started_at)} a ${at(shown.ended_at)}`;
    const n = minutes(shown.duration_s);
    const long = `${n} ${n === 1 ? "minuto" : "minutos"}`;
    return (
      <div className={s.split}>
        <div className={s.side}>
          {status()}
          <div className={s.middle} aria-live="polite">
            <h1 className={s.title}>{answer?.saved ? "Apuntado." : "¿Por qué paró?"}</h1>
            <p className={s.sub}><b>{long}</b>, {span}</p>
            {shown.said && !answer && <p className={s.sub}>La máquina dice: {shown.said}</p>}
            {notice && <p className={s.notice} role="alert">{notice}</p>}
          </div>
          {answer
            ? (
              <div className={s.after} style={{ visibility: answer.saved ? "visible" : "hidden" }}>
                <button className={s.open} onClick={home}>Volver al inicio</button>
                <button className={s.link} onClick={undo}>Deshacer</button>
              </div>
            )
            : more
              ? <button className={s.link} onClick={() => setMore(false)}>Volver</button>
              : <button className={s.link} onClick={() => (listing ? setOpened(null) : skip(shown.id))}>{listing ? "Volver" : "Ahora no"}</button>}
        </div>
        <div className={`${s.causes} ${more || inOthers ? s.scroll : ""}`} data-answered={!!answer}>
          {list.map((c) => (
            <button key={c.id} className={s.cause} disabled={!!answer} data-picked={c.id === picked} onClick={() => choose(c)}>
              {c.name}
              {c.id === picked
                ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.6 4.6L19 7.5" /></svg>
                : (more || inOthers) && c.group && <small>{c.group}</small>}
            </button>
          ))}
          {!more && !inOthers && causes.others.length > 0 && (
            <button className={`${s.cause} ${s.other}`} disabled={!!answer} onClick={() => setMore(true)}>Otra causa</button>
          )}
        </div>
      </div>
    );
  }

  // ===== Paros del turno =====
  const unanswered = data.stops.filter((p) => p.ask).length;
  const total = `${data.stops.length} ${data.stops.length === 1 ? "paro" : "paros"}`;
  if (listing) return (
    <div className={s.split}>
      <div className={s.side}>
        {status()}
        <div className={s.middle}>
          <h1 className={s.title}>Paros del turno.</h1>
          <p className={s.sub}><b>{total}</b>{unanswered > 0 && <>, <span className={s.missing}>{unanswered} sin causa</span></>}</p>
          {notice && <p className={s.notice} role="alert">{notice}</p>}
        </div>
        <div className={s.after}>
          <button className={s.open} onClick={() => show(false)}>Volver al inicio</button>
          <a className={s.link} href="/tablet">Cambiar de máquina</a>
        </div>
      </div>
      <div className={s.list}>
        {state === "stop" && data.since && (
          <div className={s.row} data-now><time>{at(data.since)}</time><b>En curso</b></div>
        )}
        {data.stops.map((p) => {
          const row = <><time>{at(p.started_at)}</time><b>{p.cause ?? "Sin causa"}{!p.cause && p.said && <small>{p.said}</small>}</b><span>{minutes(p.duration_s)} min</span></>;
          return p.ask
            ? <button key={p.id} className={s.row} onClick={() => setOpened(p.id)}>{row}<svg viewBox="0 0 8 14" aria-hidden="true"><path d="m1.5 1.5 5 5.5-5 5.5" /></svg></button>
            : <div key={p.id} className={s.row}>{row}</div>;
        })}
        {!!data.micro?.count && (
          <div className={s.row} data-soft><time /><b>{data.micro.count} {data.micro.count === 1 ? "microparo" : "microparos"}</b><span>{minutes(data.micro.seconds)} min</span></div>
        )}
        {!data.stops.length && !data.micro?.count && state !== "stop" && <p className={s.sub}>Ningún paro en este turno.</p>}
      </div>
    </div>
  );

  // ===== En marcha, parada o sin datos =====
  const last = data.stops[0];
  const elapsed = data.since ? (now + drift.current - Date.parse(data.since)) / 1000 : 0;
  const stopped = state === "stop" && data.since;
  return (
    <div className={s.calm}>
      <div className={s.top}>
        {status(state === "run" && data.since ? `Desde las ${at(data.since)}` : undefined)}
        <Logo />
      </div>
      <div className={s.bottom}>
        {stopped ? (
          <div>
            <p className={s.sub}>Parada desde las {at(data.since!)}</p>
            <div className={s.timer} data-long={elapsed >= 3600}>{clock(elapsed)}</div>
          </div>
        ) : <h1 className={s.huge}>{offline ? "Sin conexión" : LABEL[data.state]}.</h1>}
        {data.state !== "no_shift" && (
          <div className={s.aside}>
            {!stopped && last && <>Último paro, {at(last.started_at)}<b>{last.cause ?? "Sin causa"}, {minutes(last.duration_s)} min</b></>}
            <button className={s.open} onClick={() => show(true)}>
              Paros del turno{unanswered > 0 && <span className={s.missing}>{unanswered} sin causa</span>}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Plain({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className={s.calm}>
      <div className={s.top}><Logo /></div>
      <div className={s.bottom}><div><h1 className={s.title}>{title}</h1>{children}</div></div>
    </div>
  );
}
