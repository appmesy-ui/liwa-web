// app/pending/[[...id]]/page.tsx
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import Picker, { Option } from "@/components/Picker";
import TopNav from "@/components/TopNav";
import { day } from "@/app/dashboard/_detail/format";
import s from "@/app/dashboard/dashboard.module.css";
import { font } from "@/lib/font";
import { PendingStop, nextStop, pendingCsv } from "@/lib/pending";
import { plantDayRange } from "@/lib/plant-time";
import { ClassifyForm, Saved } from "../ClassifyForm";
import { LearnedCauses } from "../LearnedCauses";
import { StopRows } from "../StopRows";
import { Sheet } from "../Sheet";
import p from "../pending.module.css";

const LIMIT = 1000;
const WIDE = "(min-width: 821px)";
const calendarDay = (iso: string) => day(`${iso}T12:00:00Z`, "UTC");

export default function PendingPage() {
  const pathname = usePathname();
  const opened = pathname.startsWith("/pending/") ? decodeURIComponent(pathname.slice("/pending/".length)) : null;

  const [email, setEmail] = useState<string | null>(null);
  const [wide, setWide] = useState<boolean | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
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
    createClientComponentClient().auth.getSession()
      .then(({ data }) => setEmail(data.session?.user?.email ?? null)).catch(() => {});
    const asked = new URLSearchParams(window.location.search).get("line");
    if (asked) setLine(asked.toUpperCase());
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
      if (fromDay) params.set("from", plantDayRange(fromDay, fromDay, tz).fromIso);
      if (toDay) params.set("to", new Date(Date.parse(plantDayRange(toDay, toDay, tz).toExclusiveIso) - 1).toISOString());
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
  }, [fromDay, toDay]);
  useEffect(() => { load(); }, [load]);

  const lines = useMemo(() =>
    [...new Set([line, ...stops.map((r) => r.line_code?.toUpperCase())])].filter((c): c is string => !!c).sort(), [stops, line]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stops.filter((r) => (!line || r.line_code?.toUpperCase() === line) &&
      (!q || [r.machine_name, r.machine_code, r.line_code, r.said].some((t) => t?.toLowerCase().includes(q))));
  }, [stops, line, query]);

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

  function exportCsv() {
    const url = URL.createObjectURL(new Blob(["\ufeff", pendingCsv(shown)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pendientes_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const dates = !fromDay && !toDay ? "Todas las fechas"
    : fromDay && toDay ? (fromDay === toDay ? calendarDay(fromDay) : `${calendarDay(fromDay)} a ${calendarDay(toDay)}`)
    : fromDay ? `Desde el ${calendarDay(fromDay)}` : `Hasta el ${calendarDay(toDay)}`;
  const form = current && (
    <ClassifyForm key={current} id={current} stop={stops.find((r) => r.id === current)} onSaved={done} />
  );

  return (
    <div className={`${font.className} ${s.screen} ${p.screen}`} data-full-bleed>
      <TopNav current="/pending" email={email} />
      <div className={s.main}>
        <div className={`${s.top} ${p.top}`}>
          <div className={s.place}>
            <h1>Pendientes</h1>
            {!(loading && !stops.length) && !error && <span className={s.soft}>{shown.length} {shown.length === 1 ? "paro" : "paros"}</span>}
          </div>
          <div className={p.tools}>
            <label className={p.search}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5" /><path d="m11 11 3.5 3.5" /></svg>
              <input type="search" aria-label="Buscar por máquina, línea o texto" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <Picker label={line ? `Línea ${line}` : "Todas las líneas"} name="Líneas">
              {(close) => [null, ...lines].map((code) => (
                <Option key={code ?? ""} on={code === line} onClick={() => { setLine(code); close(); }}>{code ?? "Todas las líneas"}</Option>
              ))}
            </Picker>
            <Picker label={dates} name="Fechas" role="group">
              {(close) => (
                <div className={p.dates}>
                  <label>Desde<input type="date" max={toDay || undefined} value={fromDay} onChange={(e) => setFromDay(e.target.value)} /></label>
                  <label>Hasta<input type="date" min={fromDay || undefined} value={toDay} onChange={(e) => setToDay(e.target.value)} /></label>
                  <button type="button" onClick={() => { setFromDay(""); setToDay(""); close(); }}>Todas las fechas</button>
                </div>
              )}
            </Picker>
            <button type="button" className={p.export} disabled={!shown.length} onClick={exportCsv}>Exportar</button>
            <button type="button" className={p.reload} aria-label="Actualizar" title="Actualizar" data-busy={loading} disabled={loading} onClick={load}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M14 8a6 6 0 1 1-1.8-4.3M14 1.5V4.5H11" /></svg>
            </button>
          </div>
        </div>

        {error && <div role="alert" className={p.alert}>{error}</div>}
        <div className={p.layout} hidden={!!error && !stops.length} aria-busy={loading}>
          <section className={`${p.panel} ${p.list}`} aria-label="Paros pendientes">
            {saved && !wide && <p role="status" className={p.saved}>{saved.text}</p>}
            {shown.length > 0
              ? <StopRows stops={shown} current={wide ? current : null} onOpen={open} />
              : !loading && !error && <p className={p.empty}>{stops.length || fromDay || toDay ? "Ningún paro coincide con la búsqueda." : "No hay paros pendientes."}</p>}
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
      </div>
    </div>
  );
}
