"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { AlertTriangle, ArrowRight, BarChart3 } from "lucide-react";
import KpiMetric from "@/components/KpiMetric";

type KpiRow = {
  line_code: string | null;
  planned_runtime_sec: number | null;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
  trend_pp?: number | null;
  spark?: number[] | null;
};

type KpisResponse = {
  ok?: boolean;
  rows?: KpiRow[];
  series?: { bucket_ts: string; line_code: string | null; oee: number | null }[];
  error?: string;
};


const clamp01 = (n?: number | null) =>
  Math.max(0, Math.min(1, Number.isFinite(n as number) ? (n as number) : 0));
const pct = (n?: number | null) => n == null ? "—" : (clamp01(n) * 100).toFixed(1) + "%";
const dtf = new Intl.DateTimeFormat("es-ES", {
  timeZone: "UTC", year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="ui-muted text-xs">—</span>;
  const points = values.map((value, i) => (2 + 96 * i / (values.length - 1)) + "," + (26 - 24 * clamp01(value))).join(" ");
  return <svg viewBox="0 0 100 28" width="100" height="28" role="img" aria-label="Evolución del OEE">
    <polyline points={points} fill="none" stroke="var(--ui-accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
  </svg>;
}

export default function DashboardPage() {
  const supabase = createClientComponentClient();
  const router = useRouter();

  const [hydrated, setHydrated] = useState(false);
  const [range, setRange] = useState<"24h" | "7d" | "30d">("24h");
  const [fromISO, setFromISO] = useState("");
  const [toISO, setToISO] = useState("");

  const [rows, setRows] = useState<KpiRow[]>([]);
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string | null>(null);

  const [seriesByLine, setSeriesByLine] = useState<Record<string, number[]>>({});

  // filtro por línea
  const [selectedLines, setSelectedLines] = useState<Set<string> | null>(null);

  const lineCodes = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) if (r.line_code) set.add(r.line_code.toUpperCase());
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows]);



  const toggleLine = (code: string) => {
    setSelectedLines((prev) => {
      const next = new Set(prev ?? lineCodes);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const selectAll = () => setSelectedLines(null);
  const selectNone = () => setSelectedLines(new Set());

  const rowsFiltered = useMemo(() => {
    if (!rows.length) return [];
    if (selectedLines === null) return rows;
    return rows.filter((r) =>
      selectedLines.has((r.line_code || "").toUpperCase())
    );
  }, [rows, selectedLines]);

  // rango → actualiza estado Y URL (para que el botón IA lo pueda leer)
  useEffect(() => {
    const now = new Date();
    const from = new Date(now);
    if (range === "24h") from.setDate(now.getDate() - 1);
    if (range === "7d") from.setDate(now.getDate() - 7);
    if (range === "30d") from.setDate(now.getDate() - 30);
    const toStr = now.toISOString();
    const fromStr = from.toISOString();
    setToISO(toStr);
    setFromISO(fromStr);
    setHydrated(true);
    // Reflejar rango en la URL sin recargar la página
    router.replace(`/dashboard?from=${encodeURIComponent(fromStr)}&to=${encodeURIComponent(toStr)}`, { scroll: false });
  }, [range]);

  // usuario/org + detección onboarding
  useEffect(() => {
    if (!hydrated) return;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        setUserEmail(data.session?.user?.email ?? null);

        // Si no hay líneas configuradas → onboarding
        const userId = data.session?.user?.id;
        if (userId) {
          const sbAny = supabase as any;
          const { data: memberships } = await sbAny
            .schema("liwa").from("org_members")
            .select("org_id").eq("user_id", userId).limit(1);
          const orgId = memberships?.[0]?.org_id;
          if (orgId) {
            const { data: lines } = await sbAny
              .schema("liwa").from("lines")
              .select("id").eq("org_id", orgId).limit(1);
            if (!lines || lines.length === 0) {
              window.location.replace("/onboarding");
              return;
            }
          }
        }
      } catch {
        setUserEmail(null);
      }
      try {
        const meRes = await fetch("/api/me");
        const me = await meRes.json();
        setOrgName(me?.ok && me.orgs?.[0]?.name ? me.orgs[0].name : null);
      } catch {
        setOrgName(null);
      }
    })();
  }, [hydrated, supabase]);

  // Fetch KPIs
  useEffect(() => {
    if (!hydrated || !fromISO || !toISO) return;
    let mounted = true;

    const parseJsonLoosely = async (res: Response) => {
      const txt = await res.text();
      try {
        return JSON.parse(txt);
      } catch {
        return null;
      }
    };

    const load = async () => {
      try {
        setLoading(true);
        setErr(null);

        const q = new URLSearchParams({
          from: fromISO,
          to: toISO,
          step: "all",
        }).toString();

        const res = await fetch("/api/kpis?" + q);
        const json = (await parseJsonLoosely(res)) as KpisResponse | null;
        if (!res.ok || !json?.ok || !Array.isArray(json.rows)) {
          throw new Error(json?.error || "No se pudieron cargar los KPIs del periodo.");
        }
        if (!mounted) return;

        const kRows: KpiRow[] = Array.isArray(json?.rows)
          ? (json!.rows as KpiRow[])
          : [];
        setRows(
          kRows
            .slice()
            .sort((a, b) => (a.line_code || "").localeCompare(b.line_code || ""))
        );

        const by: Record<string, number[]> = {};
        for (const r of kRows) {
          const code = (r.line_code || "—").toUpperCase();
          const arr = Array.isArray(r.spark) ? r.spark : [];
          if (arr.length) {
            by[code] = arr.map((x) =>
              clamp01((Number(x) > 1 ? Number(x) / 100 : Number(x)) || 0)
            );
          }
        }
        if (json?.series?.length && !Object.keys(by).length) {
          const arr = json.series
            .slice()
            .sort(
              (a, b) =>
                new Date(a.bucket_ts).getTime() -
                new Date(b.bucket_ts).getTime()
            );
          for (const r of arr) {
            const code = (r.line_code || "—").toUpperCase();
            if (r.oee == null) continue;
            const n = clamp01(Number(r.oee));
            if (!by[code]) by[code] = [];
            by[code].push(n);
          }
        }

        setSeriesByLine(by);
      } catch (e: any) {
        if (!mounted) return;
        setErr(e?.message ?? "Error inesperado");
        setRows([]);
        setSeriesByLine({});
      } finally {
        if (mounted) setLoading(false);
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, [hydrated, fromISO, toISO]);

  // Contador de pendientes
  useEffect(() => {
    if (!fromISO || !toISO) return;
    let alive = true;
    setPendingCount(null);
    (async () => {
      try {
        const qs = new URLSearchParams({ state: "pending", limit: "1" });
        if (fromISO) qs.set("from", fromISO);
        if (toISO) qs.set("to", toISO);
        const res = await fetch(`/api/downtimes?${qs.toString()}`, {
          cache: "no-store",
        });
        const j = await res.json();
        if (!alive) return;
        if (j?.ok) setPendingCount(Number(j.total_count ?? 0));
        else setPendingCount(null);
      } catch {
        if (alive) setPendingCount(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [fromISO, toISO]);

  const rowsForAgg = rowsFiltered;

  const agg = useMemo(() => {
    const rs = rowsForAgg;
    if (!rs.length) return null;
    const totPlan = rs.reduce(
      (acc, r) => acc + (r.planned_runtime_sec ?? 0),
      0
    );
    const w = (r: KpiRow) => (r.planned_runtime_sec ?? 0) / (totPlan || 1);
    const availability = rs.reduce(
      (a, r) => a + clamp01(r.availability) * w(r),
      0
    );
    const performance = rs.reduce(
      (a, r) => a + clamp01(r.performance) * w(r),
      0
    );
    const quality = rs.reduce((a, r) => a + clamp01(r.quality) * w(r), 0);
    const oee = availability * performance * quality;
    return { availability, performance, quality, oee };
  }, [rowsForAgg]);


  const rangeQS = useMemo(() => new URLSearchParams({ from: fromISO, to: toISO }).toString(), [fromISO, toISO]);
  const busy = !hydrated || loading;
  const period = range === "24h" ? "Últimas 24 horas" : range === "7d" ? "Últimos 7 días" : "Últimos 30 días";

  return (
    <main className="ui-page">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="ui-muted text-sm mb-1">{orgName || "Operaciones"}{userEmail && <span className="sr-only"> · {userEmail}</span>}</div>
          <h1>Dashboard</h1>
          <p className="ui-muted mt-2 text-sm">OEE y rendimiento de las líneas</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="ui-segments" aria-label="Periodo">
            {(["24h", "7d", "30d"] as const).map((r) => (
              <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>{r === "24h" ? "24 h" : r === "7d" ? "7 días" : "30 días"}</button>
            ))}
          </div>
          <Link className="ui-button" href="/dashboard/reporting"><BarChart3 size={16} /> Informes</Link>
        </div>
      </header>

      {err && <div role="alert" className="ui-error">{err}</div>}

      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2>{period}</h2>
        {fromISO && toISO && <span className="ui-muted text-xs">{dtf.format(new Date(fromISO))} – {dtf.format(new Date(toISO))} UTC</span>}
      </div>
      <section className="ui-stat-grid" aria-label="Indicadores del periodo" aria-busy={busy}>
        <KpiMetric label="OEE" value={agg?.oee} loading={busy} primary />
        <KpiMetric label="Disponibilidad" value={agg?.availability} loading={busy} href={"/dashboard/availability?" + rangeQS} />
        <KpiMetric label="Rendimiento" value={agg?.performance} loading={busy} href={"/dashboard/performance?" + rangeQS} />
        <KpiMetric label="Calidad" value={agg?.quality} loading={busy} href={"/dashboard/quality?" + rangeQS} />
      </section>

      <Link href="/pending" className="ui-panel ui-pad flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AlertTriangle size={22} className="ui-warning shrink-0" />
          <div><h2>Paros sin clasificar</h2><p className="ui-muted text-xs mt-1">Pendientes del periodo seleccionado</p></div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-2xl font-semibold tabular-nums">{pendingCount ?? "—"}</span>
          <span className="ui-muted text-sm hidden sm:block">Ver pendientes</span><ArrowRight size={18} />
        </div>
      </Link>

      <section className="ui-panel">
        <div className="ui-panel-head">
          <div>
            <h2>Rendimiento por línea</h2>
            <p className="ui-muted text-xs mt-1">{busy ? "Cargando…" : rowsFiltered.length + " de " + rows.length + " líneas"}</p>
          </div>
          {lineCodes.length > 0 && <div className="flex flex-wrap gap-1.5 items-center" aria-label="Filtrar líneas">
            {lineCodes.map((code) => <button key={code} type="button" className="ui-pill" aria-pressed={selectedLines === null || selectedLines.has(code)} onClick={() => toggleLine(code)}>{code}</button>)}
            <button type="button" className="ui-pill" onClick={selectAll}>Todos</button>
            <button type="button" className="ui-pill" onClick={selectNone}>Ninguno</button>
          </div>}
        </div>
        <div className="ui-table-wrap">
          <table className="ui-table-modern">
            <thead><tr>
              <th scope="col">Línea</th><th scope="col">Disponibilidad</th><th scope="col">Rendimiento</th>
              <th scope="col">Calidad</th><th scope="col">OEE</th><th scope="col">Tendencia OEE</th>
            </tr></thead>
            <tbody>
              {busy || !rowsFiltered.length ? <tr><td className="ui-empty" colSpan={6}>{busy ? "Cargando indicadores…" : err ? "No se pudieron cargar los datos." : rows.length ? "No hay líneas seleccionadas." : "Sin datos en este periodo."}</td></tr> :
                rowsFiltered.map((r, i) => {
                  const code = (r.line_code || "—").toUpperCase();
                  const serie = seriesByLine[code] || [];
                  const delta = serie.length >= 2 ? (serie[serie.length - 1] - serie[0]) * 100 : null;
                  return <tr key={code + "-" + i}>
                    <td className="font-semibold">{code}</td>
                    <td>{pct(r.availability)}</td><td>{pct(r.performance)}</td><td>{pct(r.quality)}</td>
                    <td className="font-semibold">{pct(r.oee)}</td>
                    <td><div className="flex justify-end items-center gap-3"><Sparkline values={serie} />
                      <span className={"text-xs " + (delta === null ? "ui-muted" : delta > 0 ? "ui-positive" : delta < 0 ? "ui-danger" : "ui-muted")}>
                        {delta === null ? "—" : (delta > 0 ? "+" : "") + delta.toFixed(1) + " pp"}
                      </span>
                    </div></td>
                  </tr>;
                })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
