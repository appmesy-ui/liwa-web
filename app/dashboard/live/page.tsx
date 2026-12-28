// app/dashboard/live/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import FinishedUnits from "@/components/FinishedUnits";
import type { MachineState } from "@/lib/live-machines";
import { formatPlantDateTime } from "@/lib/plant-time";

const REFRESH_MS = 10_000;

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
  output_machine: string | null;
  units_finished_shift: number | null;
};

type LiveShift = {
  id: string;
  name: string;
  shift_date: string | null;
  starts_at: string;
  ends_at: string;
  timezone: string;
  lines: string[];
};

type LiveMachine = {
  id: string;
  code: string;
  name: string | null;
  line_code: string | null;
  is_output: boolean;
  state: MachineState;
  last_at: string | null;
  age_sec: number | null;
  speed_u_min: number | null;
  units_good: number;
  units_scrap: number;
};

type LiveResp =
  | {
      ok: true;
      now: string;
      timezone: string;
      plant_name: string;
      shifts: LiveShift[];
      rows: LiveRow[];
      machines: LiveMachine[];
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

const nf = new Intl.NumberFormat("es-ES", { useGrouping: "always" } as Intl.NumberFormatOptions);
const nf1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });

function formatPlantTime(value: string, zone?: string | null) {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: zone || "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).format(new Date(value));
}

/* ===== Página Live Turno + Máquinas ===== */
export default function LiveDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [data, setData] = useState<LiveResp | null>(null);

  // Refresco cada 10 s, solo con la pestaña a la vista y sin solapar peticiones.
  useEffect(() => {
    let cancelled = false;

    let busy = false;

    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const res = await fetch("/api/live-kpis", { cache: "no-store" });
        const json: LiveResp = await res.json();
        if (cancelled) return;
        if (!json.ok) {
          throw new Error((json as any).error || "Error en live-kpis");
        }
        setData(json);
        setErr(null);
      } catch (e: any) {
        // Se mantiene lo último que se vio, con el aviso de que no se actualiza.
        if (!cancelled) setErr(e?.message || "Error cargando live KPIs");
      } finally {
        busy = false;
        if (!cancelled) setLoading(false);
      }
    }

    load();
    const id = setInterval(load, REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  const info = data && data.ok ? data : null;
  const shifts = info?.shifts ?? [];
  const rows = info?.rows ?? [];
  const machines = info?.machines ?? [];
  const silent = machines.filter((m) => m.state === "stale");
  const lastAt = machines.reduce<string | null>(
    (max, m) => (m.last_at && (!max || m.last_at > max) ? m.last_at : max), null);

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
  }, [info]);

  return (
    <main className="liwa-page px-5 py-6 md:px-8 md:py-8 space-y-6">
      <header className="mb-2 space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <span className="relative flex h-4 w-4"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-50" /><span className="relative inline-flex h-4 w-4 rounded-full bg-cyan-400 shadow-[0_0_18px_rgba(34,211,238,.9)]" /></span>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Live · Turno actual</h1>
          <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-2.5 py-1 text-[10px] font-bold tracking-wider text-cyan-300">EN VIVO</span>
        </div>
        <p className="text-sm text-slate-300">
          KPIs en curso del turno activo (A, P, Q, OEE) calculados desde el
          inicio del turno hasta el momento actual, sin esperar al cierre del día.
        </p>
        {info && (
          <p className="text-xs text-slate-400">
            Actualizado {formatPlantTime(info.now, info.timezone)}
            {" · "}
            {lastAt ? `último dato de planta ${formatPlantTime(lastAt, info.timezone)}` : "sin datos de planta en este turno"}
          </p>
        )}
      </header>

      {err && (
        <div className="mb-2 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-rose-200 text-sm">
          {err}
          {info && " · Los datos de abajo son los últimos recibidos y no se están actualizando."}
        </div>
      )}

      {silent.length > 0 && (
        <div role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          <strong>
            {silent.length === 1 ? "Hay una máquina que no envía datos: " : `Hay ${silent.length} máquinas que no envían datos: `}
          </strong>
          {silent.map((m) => `${m.code} (${silence(m)})`).join(", ")}. Mientras no lleguen, ese
          tiempo cuenta como parado y el OEE baja aunque la máquina esté en marcha.
        </div>
      )}

      {/* Info de turno activo */}
      <section className="liwa-panel p-4 md:p-5">
        <h2 className="text-lg font-semibold tracking-tight text-slate-100 mb-3">
          {shifts.length > 1 ? "Turnos en curso" : "Turno en curso"}{info?.plant_name ? ` · ${info.plant_name}` : ""}
        </h2>

        {info && shifts.length === 0 && (
          <div className="text-sm text-slate-300">
            No hay ningún turno activo en este momento.
          </div>
        )}

        <div className="divide-y divide-white/10">
          {info && shifts.map((s) => {
            const total = (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 1000;
            const elapsed = (Date.parse(info.now) - Date.parse(s.starts_at)) / 1000;
            const progress = total > 0 ? clamp01(elapsed / total) : null;
            return (
              <div key={s.id} className="grid gap-3 py-3 first:pt-0 last:pb-0 md:grid-cols-4 text-sm text-slate-200">
                <div>
                  <div className="text-xs text-slate-400">{s.shift_date ?? "—"}</div>
                  <div className="font-medium">{s.name}</div>
                  <div className="text-xs text-slate-300">{s.lines.length ? s.lines.join(", ") : "Toda la planta"}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Inicio / Fin · {s.timezone}</div>
                  <div className="font-medium">
                    {formatPlantDateTime(s.starts_at, s.timezone)} →{" "}
                    {formatPlantDateTime(s.ends_at, s.timezone)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Tiempo transcurrido</div>
                  <div className="font-medium">{fmtHMS(elapsed)} de {fmtHMS(total)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Progreso turno</div>
                  <div className="font-medium">{pct(progress, 1)}</div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-950/70 ring-1 ring-white/[0.06]">
                    <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-500 transition-[width] duration-500" style={{ width: `${(progress ?? 0) * 100}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* KPIs agregados live */}
      <section className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card
          title="Availability (A) · live"
          valueNum={resumen.aAvg}
          value={loading ? "…" : pct(resumen.aAvg)}
          hint="Disponibilidad del turno hasta ahora"
        />
        <Card
          title="Performance (P) · live"
          valueNum={resumen.pAvg}
          value={loading ? "…" : pct(resumen.pAvg)}
          hint="Velocidad vs ciclo ideal en el turno"
        />
        <Card
          title="Quality (Q) · live"
          valueNum={resumen.qAvg}
          value={loading ? "…" : pct(resumen.qAvg)}
          hint="Calidad del turno hasta ahora"
        />
        <Card
          title="OEE · live"
          valueNum={resumen.oAvg}
          value={loading ? "…" : pct(resumen.oAvg)}
          hint="A × P × Q sobre el turno en curso"
        />
      </section>

      <FinishedUnits rows={rows} />

      {/* Tabla por línea */}
      <section className="liwa-panel p-4 md:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-slate-100">
            Líneas en el turno actual
          </h2>
          {loading && (
            <span className="text-xs text-slate-400">Cargando…</span>
          )}
        </div>

        <div className="liwa-table">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-950/60 text-slate-300">
                <tr>
                  <th className="text-left px-3 py-2">Línea</th>
                  <th className="text-right px-3 py-2">A (live)</th>
                  <th className="text-right px-3 py-2">P (live)</th>
                  <th className="text-right px-3 py-2">Q (live)</th>
                  <th className="text-right px-3 py-2">OEE (live)</th>
                  <th className="text-right px-3 py-2">Tiempo planificado</th>
                  <th className="text-right px-3 py-2">Terminadas</th>
                  <th className="text-right px-3 py-2">Buenas (suma máq.)</th>
                  <th className="text-right px-3 py-2">Scrap (suma máq.)</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-3 py-4 text-slate-400"
                    >
                      Cargando…
                    </td>
                  </tr>
                )}
                {!loading && (!rows || rows.length === 0) && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-3 py-4 text-slate-400"
                    >
                      Sin datos de producción todavía en el turno actual.
                    </td>
                  </tr>
                )}
                {!loading &&
                  rows &&
                  rows.map((r) => (
                    <tr
                      key={r.line_code}
                      className="border-t border-white/10 hover:bg-white/[0.03]"
                    >
                      <td className="px-3 py-2 font-medium text-slate-100">
                        {r.line_code}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {pct(r.availability)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {pct(r.performance)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {pct(r.quality)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {pct(r.oee)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {fmtHMS(r.planned_runtime_sec)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {r.units_finished_shift == null ? "—" : nf.format(r.units_finished_shift)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {nf.format(r.units_good)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {nf.format(r.units_scrap)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Máquinas dadas de alta en Configuración, con lo último que han enviado */}
      <section className="liwa-panel p-4 md:p-5">
        <h2 className="text-lg font-semibold tracking-tight text-slate-100 mb-3">
          Máquinas · último dato
        </h2>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {machines.map((m) => <MachineCard key={m.id} m={m} zone={info?.timezone} />)}
        </div>
        {info && machines.length === 0 && (
          <div className="text-sm text-slate-400">
            No hay máquinas dadas de alta. Créalas en Configuración con el mismo código que usa el gateway.
          </div>
        )}
      </section>
    </main>
  );
}

/* ===== UI bits ===== */
const STATES: Record<MachineState, { label: string; cls: string }> = {
  run: { label: "En marcha", cls: "border-emerald-500/40 bg-emerald-500/20 text-emerald-300" },
  stop: { label: "Parada", cls: "border-rose-500/40 bg-rose-500/20 text-rose-300" },
  stale: { label: "Sin datos", cls: "border-amber-500/40 bg-amber-500/20 text-amber-200" },
  waiting: { label: "Esperando datos", cls: "border-slate-500/40 bg-slate-500/20 text-slate-300" },
  no_shift: { label: "Sin turno", cls: "border-slate-500/40 bg-slate-500/20 text-slate-300" },
};

const silence = (m: LiveMachine) =>
  m.age_sec == null ? "nada en este turno" : `desde hace ${fmtHMS(m.age_sec)}`;

function MachineCard({ m, zone }: { m: LiveMachine; zone?: string }) {
  const state = STATES[m.state];
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-semibold">{m.code}</div>
          <div className="truncate text-xs text-slate-400">
            {[m.name !== m.code ? m.name : null, m.line_code ? `Línea ${m.line_code}${m.is_output ? " (última)" : ""}` : "Sin línea"].filter(Boolean).join(" · ")}
          </div>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-1 text-xs ${state.cls}`}>{state.label}</span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-sm">
        <Stat label="Unidades/min" value={m.speed_u_min == null ? "—" : nf1.format(m.speed_u_min)} />
        <Stat label="Buenas" value={nf.format(m.units_good)} />
        <Stat label="Scrap" value={nf.format(m.units_scrap)} />
      </div>
      <div className="text-xs text-slate-400">
        {m.last_at
          ? `Último dato ${formatPlantTime(m.last_at, zone)} · hace ${fmtHMS(Math.max(1, m.age_sec ?? 0))}`
          : m.state === "no_shift" ? "No tiene turno en este momento" : "Sin datos en este turno"}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 p-2">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function Card({
  title,
  value,
  valueNum,
  hint,
}: {
  title: string;
  value: string;
  valueNum?: number | null;
  hint?: string;
}) {
  const normalized = Math.max(0, Math.min(1, Number(valueNum) || 0));
  const percent = normalized * 100;
  const gradient = percent < 60
    ? "linear-gradient(90deg,#fb7185,#ef4444)"
    : percent < 75
      ? "linear-gradient(90deg,#fb923c,#f59e0b)"
      : percent < 85
        ? "linear-gradient(90deg,#facc15,#eab308)"
        : percent < 95
          ? "linear-gradient(90deg,#22d3ee,#0ea5e9)"
          : "linear-gradient(90deg,#2dd4bf,#22c55e)";
  return (
    <div className="liwa-card p-5">
      <div className="text-slate-200/90 text-sm">{title}</div>
      <div className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
        {value}
      </div>
      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-950/70 p-[2px] ring-1 ring-white/[0.06]" role="progressbar" aria-label={`${title}: ${value}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
        <div className="h-full rounded-full transition-[width,background-color] duration-500" style={{ width: `${percent}%`, background: gradient }} />
      </div>
      {hint ? (
        <div className="mt-1 text-xs text-slate-400">{hint}</div>
      ) : null}
    </div>
  );
}

