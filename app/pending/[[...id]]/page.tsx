// app/pending/[[...id]]/page.tsx
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import DatesPicker from "@/components/DatesPicker";
import LinePicker from "@/components/LinePicker";
import Picker, { Option } from "@/components/Picker";
import Screen from "@/components/Screen";
import s from "@/app/dashboard/dashboard.module.css";
import { downloadCsv } from "@/lib/csv";
import { Days } from "@/lib/days";
import { PendingStop, nextStop, pendingCsv } from "@/lib/pending";
import { plantDayRange } from "@/lib/plant-time";
import type { RunningStop } from "@/lib/running-stops";
import { ClassifyForm, Saved } from "../ClassifyForm";
import { LearnedCauses } from "../LearnedCauses";
import { RunningRows, StopRows } from "../StopRows";
import { Sheet } from "../Sheet";
import p from "../pending.module.css";

const LIMIT = 1000;
const WIDE = "(min-width: 821px)";
const ALL_DAYS: Days = { from: "", to: "" };
const LOOK_EVERY_MS = 10_000;

type Machine = { id: string; code: string | null; name: string; line_code: string | null; timezone: string | null };
const upper = (code: string | null) => code?.toUpperCase() ?? "";

export default function PendingPage() {
  const pathname = usePathname();
  const opened = pathname.startsWith("/pending/") ? decodeURIComponent(pathname.slice("/pending/".length)) : null;

  const [wide, setWide] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [machine, setMachine] = useState<string | null>(null);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [running, setRunning] = useState<RunningStop[]>([]);
  const [query, setQuery] = useState("");
  const [days, setDays] = useState(ALL_DAYS);
  const [stops, setStops] = useState<PendingStop[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [first, setFirst] = useState<string | null>(null);
  const [learnedVersion, setLearnedVersion] = useState(0);
  const zone = useRef<string | null>(null); // los días se piden en la hora de la planta; la da la primera carga
  const turn = useRef(0);

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search);
    setSelected((asked.get("line") ?? "").split(",").filter(Boolean).map(upper));
    setMachine(asked.get("machine")?.toUpperCase() ?? null);
    const media = window.matchMedia(WIDE);
    const check = () => setWide(media.matches);
    check();
    media.addEventListener("change", check);
    return () => media.removeEventListener("change", check);
  }, []);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ state: "pending", limit: String(LIMIT) });
      const tz = zone.current ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (days.from) params.set("from", plantDayRange(days.from, days.from, tz).fromIso);
      if (days.to) params.set("to", new Date(Date.parse(plantDayRange(days.to, days.to, tz).toExclusiveIso) - 1).toISOString());
      const json = await fetch(`/api/downtimes?${params}`, { cache: "no-store" }).then((r) => r.json());
      if (mine !== turn.current) return;
      if (!json?.ok) throw new Error();
      const rows = json.rows as PendingStop[];
      zone.current ??= rows.find((r) => r.plant_timezone)?.plant_timezone ?? null;
      setStops(rows);
      setTotal(Number(json.total_count ?? rows.length));
      setError(null);
    } catch {
      if (mine === turn.current) setError("No se han podido cargar los paros pendientes.");
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, [days]);
  useEffect(() => { load(); }, [load]);

  // Las máquinas paradas ahora. Cuando una vuelve a marchar, su paro puede haber quedado pendiente.
  const stopped = useRef("");
  useEffect(() => {
    let alive = true;
    const look = async () => {
      if (document.hidden) return;
      const json = await fetch("/api/running-stops", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
      if (!alive) return;
      const now = (json?.stops ?? []) as RunningStop[];
      if (json?.ok) setMachines(json.machines);
      setRunning(now);
      const keys = now.map((r) => r.machine_id + r.started_at);
      if (json?.ok && stopped.current.split(",").some((k) => k && !keys.includes(k))) load();
      if (json?.ok) stopped.current = keys.join();
    };
    look();
    const timer = setInterval(look, LOOK_EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => { alive = false; clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [load]);

  // Los filtros van en la dirección: así cada puesto puede guardar la de su máquina.
  function filter(nextLines: string[], nextMachine: string | null) {
    setSelected(nextLines);
    setMachine(nextMachine);
    const params = new URLSearchParams(window.location.search);
    if (nextLines.length) params.set("line", nextLines.join()); else params.delete("line");
    if (nextMachine) params.set("machine", nextMachine); else params.delete("machine");
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
  }

  const lines = useMemo(() =>
    [...new Set([...selected, ...machines.map((m) => upper(m.line_code)), ...stops.map((r) => upper(r.line_code))])].filter(Boolean).sort(),
  [stops, selected, machines]);
  const choices = machines.filter((m) => m.code && (!selected.length || selected.includes(upper(m.line_code))));
  const matches = useCallback((r: { line_code: string | null; machine_code: string | null; machine_name: string | null; said?: string | null }) => {
    const q = query.trim().toLowerCase();
    return (!selected.length || selected.includes(upper(r.line_code))) && (!machine || upper(r.machine_code) === machine) &&
      (!q || [r.machine_name, r.machine_code, r.line_code, r.said].some((t) => t?.toLowerCase().includes(q)));
  }, [query, selected, machine]);
  const shown = useMemo(() => stops.filter(matches), [stops, matches]);
  const ongoing = running.flatMap(({ machine_id, started_at }) => {
    const m = machines.find((x) => x.id === machine_id);
    if (!m || !matches({ ...m, machine_code: m.code, machine_name: m.name })) return [];
    const tz = m.timezone ?? "UTC", at = Date.parse(started_at);
    if (days.from && at < Date.parse(plantDayRange(days.from, days.from, tz).fromIso)) return [];
    if (days.to && at >= Date.parse(plantDayRange(days.to, days.to, tz).toExclusiveIso)) return [];
    return [{ ...m, started_at }];
  });

  // En pantallas anchas siempre hay un paro abierto; se mantiene aunque lleguen otros nuevos.
  useEffect(() => {
    if (!loading) setFirst((now) => (now && shown.some((r) => r.id === now) ? now : shown[0]?.id ?? null));
  }, [shown, loading]);
  const current = opened ?? (wide ? first : null);

  const go = useCallback((id: string | null, how: "pushState" | "replaceState") =>
    window.history[how](null, "", `/pending${id ? `/${encodeURIComponent(id)}` : ""}${window.location.search}`), []);
  const open = (id: string) => {
    setSaved(null);
    go(id, wide ? "replaceState" : "pushState");
  };

  function done(result: Saved) {
    if (!current) return;
    const next = nextStop(shown, current);
    setSaved(result);
    setStops((all) => all.filter((r) => r.id !== current));
    setTotal((n) => Math.max(0, n - 1));
    setFirst(next);
    go(wide && opened ? next : null, "replaceState");
    if (result.learned) {
      setLearnedVersion((v) => v + 1);
      load();
    }
  }

  const form = current && (
    <ClassifyForm key={current} id={current} stop={stops.find((r) => r.id === current)} onSaved={done} />
  );

  return (
    <Screen current="/pending" className={p.screen}>
      <div className={`${s.top} ${p.top}`}>
        <div className={s.place}>
          <h1>Pendientes</h1>
          {!(loading && !stops.length) && !error && <span className={s.soft}>{shown.length} {shown.length === 1 ? "paro" : "paros"}</span>}
        </div>
        <div className={p.tools} data-tools>
          <label className={p.search}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5" /><path d="m11 11 3.5 3.5" /></svg>
            <input type="search" aria-label="Buscar por máquina, línea o texto" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <LinePicker codes={lines} selected={selected} 
            onChange={(next) => filter(next, next.length && !machines.some((m) => upper(m.code) === machine && next.includes(upper(m.line_code))) ? null : machine)} />
          {machines.length > 1 && (
            <Picker label={machine ? machines.find((m) => upper(m.code) === machine)?.name ?? machine : "Todas las máquinas"} name="Máquinas">
              {(close) => <>
                <Option on={!machine} onClick={() => { filter(selected, null); close(); }}>Todas las máquinas</Option>
                {choices.map((m) => (
                  <Option key={m.id} on={upper(m.code) === machine} onClick={() => { filter(selected, upper(m.code)); close(); }}>{lines.length > 1 && m.line_code ? `${m.name}, ${m.line_code}` : m.name}</Option>
                ))}
              </>}
            </Picker>
          )}
          <DatesPicker days={days} onChange={setDays} shortcuts={[{ label: "Todas las fechas", days: ALL_DAYS }]} />
          <button type="button" className={p.export} disabled={!shown.length} onClick={() => downloadCsv(`pendientes_${new Date().toISOString().slice(0, 10)}.csv`, pendingCsv(shown))}>Exportar</button>
          <button type="button" className={p.reload} aria-label="Actualizar" title="Actualizar" data-busy={loading} disabled={loading} onClick={load}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M14 8a6 6 0 1 1-1.8-4.3M14 1.5V4.5H11" /></svg>
          </button>
        </div>
      </div>

      {error && <div role="alert" className={p.alert}>{error}</div>}
      <div className={p.layout} hidden={!!error && !stops.length} aria-busy={loading}>
        <section className={`${p.panel} ${p.list}`} aria-label="Paros pendientes">
          {saved && !wide && <p role="status" className={p.saved}>{saved.text}</p>}
          {ongoing.length > 0 && <RunningRows stops={ongoing} />}
          {shown.length > 0
            ? <StopRows stops={shown} current={wide ? current : null} onOpen={open} />
            : !loading && !error && <p className={p.empty}>{stops.length || days.from || days.to ? "Ningún paro pendiente con estos filtros." : "No hay paros pendientes."}</p>}
          {total > stops.length && <p className={p.empty}>Se ven los {stops.length} más recientes de {total}. Elige fechas para ver los anteriores.</p>}
        </section>
        <div className={p.side}>
          {wide && (
            <section className={`${p.panel} ${p.stop}`} aria-label="Clasificar paro">
              {saved && <p role="status" className={p.saved}>{saved.text}</p>}
              {form || (!loading && !error && <p className={p.empty}>Elige un paro de la lista.</p>)}
            </section>
          )}
          <LearnedCauses key={learnedVersion} />
        </div>
      </div>
      {wide === false && form && <Sheet onClose={() => go(null, "replaceState")}>{form}</Sheet>}
    </Screen>
  );
}
