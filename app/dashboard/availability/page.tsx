// app/dashboard/availability/page.tsx
"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import TopNav from "@/components/TopNav";
import { KpiRow, clamp01, level, lineCode, pct } from "@/lib/dashboard";
import { font } from "@/lib/font";
import { Period, RANGES, Range, periodOf, rangeOf } from "@/lib/ranges";
import type { StopBreakdown } from "@/lib/stop-breakdown";
import type { Lane } from "@/lib/stop-timeline";
import Pareto from "./Pareto";
import StopGroupCard, { Chevron } from "./StopGroups";
import StopList from "./StopList";
import Timeline from "./Timeline";
import s from "../dashboard.module.css";
import a from "./availability.module.css";

type Stops = StopBreakdown & { from: string; to: string; timezone: string | null; lanes: Lane[] };

export default function AvailabilityPage() {
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get("from");
  const to = params.get("to");
  const period = useMemo<Period | null>(() => (from && to ? { from, to } : null), [from, to]);
  const [rows, setRows] = useState<KpiRow[] | null>(null);
  const [stops, setStops] = useState<Stops | null>(null);
  const [failed, setFailed] = useState({ rows: false, stops: false });
  const [loading, setLoading] = useState(true);
  const [showPareto, setShowPareto] = useState(false);
  const [email, setEmail] = useState<string | null>(null);

  const choose = (range: Range) => {
    const q = new URLSearchParams(window.location.search);
    Object.entries(periodOf(range)).forEach(([k, v]) => q.set(k, v));
    router.replace(`/dashboard/availability?${q}`, { scroll: false });
  };

  // Sin fechas, las últimas 24 horas
  useEffect(() => {
    if (!period) choose("24h");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  useEffect(() => {
    createClientComponentClient().auth.getSession()
      .then(({ data }) => setEmail(data.session?.user?.email ?? null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!period) return;
    const abort = new AbortController();
    const get = async (url: string) => {
      const json = await (await fetch(url, { cache: "no-store", signal: abort.signal })).json();
      if (!json?.ok) throw new Error(json?.error);
      return json;
    };
    setLoading(true);
    Promise.allSettled([
      get(`/api/kpis?${new URLSearchParams({ ...period, step: "all" })}`),
      get(`/api/stop-breakdown?${new URLSearchParams({ ...period })}`),
    ]).then(([kpis, breakdown]) => {
      if (abort.signal.aborted) return;
      setRows(kpis.status === "fulfilled" ? (kpis.value.rows ?? []).filter((r: KpiRow) => r.line_code) : []);
      setStops(breakdown.status === "fulfilled" ? breakdown.value : null);
      setFailed({ rows: kpis.status === "rejected", stops: breakdown.status === "rejected" });
      setLoading(false);
    });
    return () => abort.abort();
  }, [period]);

  // De mejor a peor; la media pesa cada línea por su tiempo planificado
  const lines = useMemo(
    () => (rows ?? []).filter((r) => r.availability != null).sort((x, y) => clamp01(y.availability) - clamp01(x.availability)),
    [rows]
  );
  const names = useMemo(() => new Map((stops?.lanes ?? []).map((l) => [l.id, l.name])), [stops]);
  const weight = (r: KpiRow) => Math.max(1, r.planned_runtime_sec ?? 1);
  const value = lines.length
    ? lines.reduce((sum, r) => sum + clamp01(r.availability) * weight(r), 0) / lines.reduce((sum, r) => sum + weight(r), 0)
    : null;
  const { label, tone } = level(value);
  const current = period && rangeOf(period);

  return (
    <div className={`${font.className} ${s.screen} ${a.screen}`} data-full-bleed>
      <TopNav current="/dashboard" email={email} />
      <div className={s.main}>
        <div className={s.top}>
          <div className={s.place}>
            <Link href="/dashboard" className={a.back} aria-label="Volver al Dashboard">
              <svg viewBox="0 0 8 12" aria-hidden="true"><path d="M6.5 1.5 2 6l4.5 4.5" /></svg>
            </Link>
            <h1>Disponibilidad</h1>
            {lines.length > 0 && <span className={s.soft}>{lines.length === 1 ? `Línea ${lineCode(lines[0])}` : `${lines.length} líneas`}</span>}
          </div>
          <div className={s.actions}>
            <button type="button" className={s.link} disabled={!stops} onClick={() => setShowPareto(true)}>Pareto</button>
            <div className={s.segments} role="group" aria-label="Periodo">
              {(Object.keys(RANGES) as Range[]).map((r) => (
                <button key={r} type="button" aria-pressed={r === current} onClick={() => choose(r)}>{RANGES[r].label}</button>
              ))}
            </div>
          </div>
        </div>

        <div className={s.content} data-loading={loading} aria-busy={loading}>
          <section className={a.summary} data-tone={value == null ? undefined : tone}>
            <div className={a.big}>{value == null ? "—" : <>{pct(value)}<em>%</em></>}</div>
            <div>
              <p className={a.level} role={failed.rows ? "alert" : undefined}>
                {value != null ? label : failed.rows ? "No se ha podido cargar la disponibilidad." : rows ? "Sin datos en este periodo." : "\u00a0"}
              </p>
              <div className={a.split}>
                {value != null && <i style={{ flexGrow: value }} />}
                <i style={{ flexGrow: value == null ? 1 : 1 - value }} data-empty={value == null} />
              </div>
              <div className={a.caption}>
                <span>Disponible</span>
                <span>Pérdida <b>{value == null ? "—" : `${pct(1 - value)} %`}</b></span>
              </div>
            </div>
          </section>

          {failed.stops && <div role="alert" className={a.notice}>No se han podido cargar los paros por tipo ni la cronología.</div>}
          {stops && <Timeline lanes={stops.lanes} from={stops.from} to={stops.to} zone={stops.timezone} />}

          <div className={a.pair}>
            <StopGroupCard title="No planificados" hint="Descuentan del OEE" tone="unplanned" group={stops?.unplanned} />
            <div>
              <StopGroupCard title="Planificados" hint="No descuentan del OEE" tone="planned" group={stops?.planned} />
              {lines.length > 0 && period && (
                <section className={a.panel}>
                  <h3>Líneas</h3>
                  {lines.map((r) => (
                    <Link
                      key={lineCode(r)} className={a.line} data-tone={level(r.availability).tone}
                      href={`/dashboard/availability/${encodeURIComponent(r.line_code!)}?${new URLSearchParams(period)}`}
                    >
                      <span>{lineCode(r)}</span>
                      <span className={a.bar}><i style={{ width: `${clamp01(r.availability) * 100}%` }} /></span>
                      <span>{pct(r.availability)} %</span>
                      <Chevron />
                    </Link>
                  ))}
                </section>
              )}
            </div>
          </div>

          {period && <StopList period={period} names={names} />}
        </div>
      </div>
      {showPareto && period && <Pareto period={period} lines={lines.map(lineCode).sort()} all={stops?.unplanned} onClose={() => setShowPareto(false)} />}
    </div>
  );
}
