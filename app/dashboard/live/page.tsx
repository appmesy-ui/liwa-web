// app/dashboard/live/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import LiveKpiCard from "@/components/LiveKpiCard";
import KpiMetric, { MetricTrack } from "@/components/KpiMetric";
import { formatPlantDateTime } from "@/lib/plant-time";

/* ===== Config máquinas para tarjetas MQTT ===== */
const MACHINES = ["M1", "M2", "M5", "M7"];

/* ===== Tipos ===== */
type LiveRow = {
  line_code: string;
  plant_id: string | null;
  planned_runtime_sec: number;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
  units_total: number;
  units_good: number;
  units_scrap: number;
  units_rework: number;
};

type LiveShift = {
  shift_instance_id: string;
  org_id: string | null;
  plant_id: string | null;
  template_id: string | null;
  shift_date: string | null;
  starts_at: string;
  ends_at: string;
};

type LiveWindow = {
  from: string;
  to: string;
  elapsed_sec: number;
  shift_total_sec: number;
};

type LiveResp =
  | {
      ok: true;
      now: string;
      timezone: string;
      plant_name: string;
      active_shift: LiveShift | null;
      window: LiveWindow | null;
      rows: LiveRow[];
    }
  | { ok: false; error: string };

/* ===== Helpers ===== */
const clamp01 = (n?: number | null) =>
  Math.max(0, Math.min(1, Number.isFinite(n as number) ? (n as number) : 0));

const pct = (n?: number | null, d = 1) =>
  n == null ? "—" : `${(clamp01(n) * 100).toFixed(d)}%`;

function fmtHMS(sec?: number | null) {
  if (!Number.isFinite(sec as number) || (sec ?? 0) <= 0) return "—";
  const s = Math.trunc(sec as number);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${ss}s`;
  return `${ss}s`;
}

const nf = new Intl.NumberFormat("es-ES");

/* ===== Página Live Turno + Máquinas ===== */
export default function LiveDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [data, setData] = useState<LiveResp | null>(null);

  // refresco simple cada 30s
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setErr(null);
        setLoading(true);
        const res = await fetch("/api/live-kpis", { cache: "no-store" });
        const json: LiveResp = await res.json();
        if (cancelled) return;
        if (!json.ok) {
          throw new Error((json as any).error || "Error en live-kpis");
        }
        setData(json);
      } catch (e: any) {
        if (cancelled) return;
        setErr(e?.message || "Error cargando live KPIs");
        setData(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    const id = setInterval(load, 30000); // cada 30s
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const activeShift = data && data.ok ? data.active_shift : null;
  const plantInfo = data && data.ok ? data : null;
  const windowInfo = data && data.ok ? data.window : null;
  const rows = data && data.ok ? data.rows : [];

  const resumen = useMemo(() => {
    if (!rows || rows.length === 0) {
      return {
        aAvg: null as number | null,
        pAvg: null as number | null,
        qAvg: null as number | null,
        oAvg: null as number | null,
      };
    }
    let w = 0;
    let sumA = 0;
    let sumP = 0;
    let sumQ = 0;
    let sumO = 0;

    for (const r of rows) {
      const weight = Math.max(1, r.planned_runtime_sec ?? 1);
      const a = typeof r.availability === "number" ? clamp01(r.availability) : null;
      const p = typeof r.performance === "number" ? clamp01(r.performance) : null;
      const q = typeof r.quality === "number" ? clamp01(r.quality) : null;
      const o = typeof r.oee === "number" ? clamp01(r.oee) : null;

      w += weight;
      if (a != null) sumA += a * weight;
      if (p != null) sumP += p * weight;
      if (q != null) sumQ += q * weight;
      if (o != null) sumO += o * weight;
    }

    if (w <= 0) {
      return { aAvg: null, pAvg: null, qAvg: null, oAvg: null };
    }

    return {
      aAvg: sumA / w,
      pAvg: sumP / w,
      qAvg: sumQ / w,
      oAvg: sumO / w,
    };
  }, [rows]);

  const progressPct =
    windowInfo && windowInfo.shift_total_sec > 0
      ? windowInfo.elapsed_sec / windowInfo.shift_total_sec
      : null;


  const initialLoading = loading && !data;
  const statusText = err ? "Error de actualización" : initialLoading ? "Cargando…" : activeShift ? "Turno activo" : "Sin turno activo";
  return (
    <main className="ui-page">
      <header className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="ui-muted text-sm mb-1">{plantInfo?.plant_name || "Operaciones"}</div>
          <h1>Live</h1>
          <p className="ui-muted text-sm mt-2">Producción y OEE del turno actual</p>
        </div>
        <div className="flex flex-col items-start sm:items-end gap-1">
          <span className={"ui-badge " + (err ? "ui-danger" : activeShift ? "ui-positive" : "ui-muted")}>
            <span className="ui-badge-dot" />{statusText}
          </span>
          <span className="ui-muted text-xs">{loading && data ? "Actualizando…" : plantInfo?.now ? "Actualizado: " + formatPlantDateTime(plantInfo.now, plantInfo.timezone) : "Consulta cada 30 s"}</span>
        </div>
      </header>

      {err && <div role="alert" className="ui-error">{err}</div>}

      <section className="ui-panel ui-pad">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <h2>Turno en curso</h2>
          {plantInfo?.timezone && <span className="ui-muted text-xs">{plantInfo.timezone}</span>}
        </div>
        {activeShift && windowInfo ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="ui-muted text-xs mb-1">Fecha de turno</p><p className="font-semibold">{activeShift.shift_date ?? "—"}</p></div>
            <div><p className="ui-muted text-xs mb-1">Horario de planta</p><p className="text-sm font-medium">{formatPlantDateTime(activeShift.starts_at, plantInfo?.timezone)} – {formatPlantDateTime(activeShift.ends_at, plantInfo?.timezone)}</p></div>
            <div><p className="ui-muted text-xs mb-1">Tiempo transcurrido</p><p className="font-semibold tabular-nums">{fmtHMS(windowInfo.elapsed_sec)} <span className="ui-muted text-sm font-normal">/ {fmtHMS(windowInfo.shift_total_sec)}</span></p></div>
            <div><div className="flex justify-between gap-2 mb-2"><p className="ui-muted text-xs">Progreso del turno</p><p className="font-semibold text-sm tabular-nums">{pct(progressPct)}</p></div><MetricTrack value={progressPct} label="Progreso del turno" /></div>
          </div>
        ) : <p className="ui-muted text-sm">{initialLoading ? "Consultando turno activo…" : err ? "No se pudo consultar el turno." : "No hay ningún turno activo en este momento."}</p>}
      </section>

      <section className="ui-stat-grid" aria-label="Indicadores del turno" aria-busy={loading}>
        <KpiMetric label="OEE" value={resumen.oAvg} loading={initialLoading} primary />
        <KpiMetric label="Disponibilidad" value={resumen.aAvg} loading={initialLoading} />
        <KpiMetric label="Rendimiento" value={resumen.pAvg} loading={initialLoading} />
        <KpiMetric label="Calidad" value={resumen.qAvg} loading={initialLoading} />
      </section>

      <section className="ui-panel">
        <div className="ui-panel-head">
          <h2>Líneas en el turno actual</h2>
          <span className="ui-muted text-xs">{rows.length} líneas</span>
        </div>
        <div className="ui-table-wrap">
          <table className="ui-table-modern">
            <thead><tr>
              <th scope="col">Línea</th><th scope="col">Disponibilidad</th><th scope="col">Rendimiento</th>
              <th scope="col">Calidad</th><th scope="col">OEE</th><th scope="col">Tiempo planificado</th>
              <th scope="col">Buenas</th><th scope="col">Rechazadas</th>
            </tr></thead>
            <tbody>
              {initialLoading || !rows.length ? <tr><td className="ui-empty" colSpan={8}>{initialLoading ? "Cargando producción…" : err ? "No se pudo consultar la producción." : "Sin datos de producción en el turno actual."}</td></tr> :
                rows.map((r) => <tr key={r.line_code}>
                  <td className="font-semibold">{r.line_code}</td>
                  <td>{pct(r.availability)}</td><td>{pct(r.performance)}</td><td>{pct(r.quality)}</td>
                  <td className="font-semibold">{pct(r.oee)}</td><td>{fmtHMS(r.planned_runtime_sec)}</td>
                  <td>{nf.format(r.units_good)}</td><td>{nf.format(r.units_scrap)}</td>
                </tr>)}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div><h2>Telemetría del simulador</h2><p className="ui-muted text-xs mt-1">MQTT · tecno/demo · independiente del cálculo de KPIs</p></div>
        </div>
        <div className="ui-telemetry-grid">{MACHINES.map(code => <LiveKpiCard key={code} title={code} orgPlantFilter="tecno/demo" machineId={code} />)}</div>
      </section>
    </main>
  );
}
