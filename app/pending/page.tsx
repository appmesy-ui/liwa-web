// app/pending/page.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatPlantDateTime, plantDayRange } from "@/lib/plant-time";
import { LearnedCauses } from "@/components/LearnedCauses";

type PendingRow = {
  id: string;
  startup_gap: boolean;
  plant_timezone: string | null;
  line_code: string | null;
  machine_code: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_min: number | null;
  lvl1: string | null;
  lvl2: string | null;
  lvl3: string | null;
  classified: boolean | null;
};

type ApiResp =
  | { ok: true; rows: any[]; total_count?: number; source?: string }
  | { ok: false; error: string }
  | any;

function hmsFromMin(min: number | null) {
  if (min == null || isNaN(min)) return "—";
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h}h ${mm}m`;
}

function chipColorByMinutes(min: number | null) {
  if (min == null) return "bg-slate-700 text-slate-200";
  if (min < 15)
    return "bg-emerald-600/20 text-emerald-300 border border-emerald-600/30";
  if (min < 60)
    return "bg-amber-600/20 text-amber-300 border border-amber-600/30";
  return "bg-rose-600/20 text-rose-300 border border-rose-600/30";
}

const FIELD =
  "w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 [color-scheme:dark] focus:border-cyan-400 focus:outline-none";

export default function PendingPage() {
  const router = useRouter();
  const [lineFilter, setLineFilter] = useState<string>("ALL");
  const [query, setQuery] = useState<string>("");
  const [fromDay, setFromDay] = useState<string>("");
  const [toDay, setToDay] = useState<string>("");

  const [rows, setRows] = useState<PendingRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  // Los días se piden en la hora de la planta; la da la primera carga.
  const plantZone = useRef<string | null>(null);
  const lastLoad = useRef(0);
  const [err, setErr] = useState<string | null>(null);
  const [learned, setLearned] = useState<number | null>(null);

  async function load() {
    const seq = ++lastLoad.current;
    setLoading(true);
    setErr(null);
    try {
      const params = new URLSearchParams();
      params.set("state", "pending");
      params.set("limit", "1000");
      const zone = plantZone.current ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (fromDay) params.set("from", plantDayRange(fromDay, fromDay, zone).fromIso);
      if (toDay) {
        const end = plantDayRange(toDay, toDay, zone).toExclusiveIso;
        params.set("to", new Date(Date.parse(end) - 1).toISOString());
      }

      const res = await fetch(`/api/downtimes?${params.toString()}`, { cache: "no-store" });
      const json: ApiResp = await res.json();
      if (seq !== lastLoad.current) return;
      if (!json?.ok) throw new Error((json as any)?.error ?? "Error API");

      const mapped: PendingRow[] = (json.rows ?? []).map((r: any) => ({
        id: r.id,
        startup_gap: r.startup_gap === true,
        plant_timezone: r.plant_timezone ?? null,
        line_code: r.line_code ?? (r.line_id ? String(r.line_id).slice(0, 8) : null),
        machine_code: r.machine_code ?? (r.machine_id ? String(r.machine_id).slice(0, 8) : null),
        started_at: r.started_at ?? null,
        ended_at: r.ended_at ?? null,
        duration_min: r.duration_s != null ? Math.round(Number(r.duration_s) / 60) : null,
        lvl1: null,
        lvl2: r.n2_name ?? null,
        lvl3: r.n3_name ?? null,
        classified: r.state === "classified",
      }));

      const sorted = mapped.slice().sort((a, b) => {
        const ta = a.ended_at ? new Date(a.ended_at).getTime() : 0;
        const tb = b.ended_at ? new Date(b.ended_at).getTime() : 0;
        return ta - tb;
      });

      plantZone.current ??= sorted.find((r) => r.plant_timezone)?.plant_timezone ?? null;
      setRows(sorted);
      setTotalCount(Number(json.total_count ?? sorted.length));
    } catch (e: any) {
      if (seq !== lastLoad.current) return;
      setErr(e?.message ?? "Error inesperado");
      setRows([]);
    } finally {
      if (seq === lastLoad.current) setLoading(false);
    }
  }

  useEffect(() => {
    // Enlace desde el detalle de una línea: /pending?line=L1
    const params = new URLSearchParams(window.location.search);
    const line = params.get("line");
    if (line) setLineFilter(line.toUpperCase());
    // Al volver de clasificar un paro cuya causa LIWA ha aprendido: /pending?aprendido=3
    const others = params.get("aprendido");
    if (others !== null) {
      setLearned(Number(others) || 0);
      window.history.replaceState(null, "", "/pending");
    }
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromDay, toDay]);

  const uniqueLines = useMemo(() => {
    const set = new Set<string>();
    if (lineFilter !== "ALL") set.add(lineFilter);
    rows.forEach((r) => r.line_code && set.add(r.line_code.toUpperCase()));
    return Array.from(set).sort();
  }, [rows, lineFilter]);

  const filtered = useMemo(() => {
    const byLine =
      lineFilter === "ALL" ? rows : rows.filter((r) => (r.line_code || "").toUpperCase() === lineFilter);

    const q = query.trim().toLowerCase();
    if (!q) return byLine;
    return byLine.filter((r) => {
      return (
        (r.machine_code || "").toLowerCase().includes(q) ||
        (r.line_code || "").toLowerCase().includes(q)
      );
    });
  }, [rows, query, lineFilter]);

  function exportCSV() {
    const headers = ["id", "line_code", "machine_code", "startup_gap", "plant_timezone", "started_at", "ended_at", "duration_min", "classified"];
    const body = filtered.map((r) =>
      [r.id, r.line_code ?? "", r.machine_code ?? "", r.startup_gap, r.plant_timezone ?? "", r.started_at ?? "", r.ended_at ?? "", r.duration_min ?? "", r.classified ?? ""]
        .map((x) => (typeof x === "string" && x.includes(",") ? `"${x.replace(/"/g, '""')}"` : String(x)))
        .join(",")
    );
    const csv = [headers.join(","), ...body].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pending_${new Date().toISOString().slice(0, 19)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="liwa-page">
      <header className="sticky top-0 z-20 border-b border-cyan-300/10 bg-[#050b18]/90 backdrop-blur-xl px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <div className="max-w-6xl mx-auto flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => router.push("/dashboard")}
              className="rounded-xl bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700 border border-slate-700"
            >
              ← Volver
            </button>
            <div className="text-2xl font-semibold">Paros pendientes</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={load}
              className="liwa-primary text-sm"
            >
              Recargar
            </button>
            <button
              onClick={exportCSV}
              className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800/60"
            >
              Exportar CSV
            </button>
          </div>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-6 text-slate-100">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="grid gap-1 text-xs text-slate-400">
            Línea
            <select className={FIELD} value={lineFilter} onChange={(e) => setLineFilter(e.target.value)}>
              <option value="ALL">Todas</option>
              {uniqueLines.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-slate-400">
            Buscar
            <input className={FIELD} type="search" placeholder="Máquina o línea" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs text-slate-400">
            Desde
            <input className={FIELD} type="date" max={toDay || undefined} value={fromDay} onChange={(e) => setFromDay(e.target.value)} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs text-slate-400">
            Hasta
            <input className={FIELD} type="date" min={fromDay || undefined} value={toDay} onChange={(e) => setToDay(e.target.value)} />
          </label>
        </div>

        {learned !== null && (
          <div role="status" className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">
            Causa aprendida.
            {learned > 0 && ` También la he puesto en ${learned === 1 ? "otro paro pendiente" : `otros ${learned} paros pendientes`} con el mismo texto.`}
          </div>
        )}
        {err && (
          <div role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
            {err}
          </div>
        )}
        {!loading && !err && (
          <p className="mt-3 text-xs text-slate-400">
            {filtered.length} {filtered.length === 1 ? "paro pendiente" : "paros pendientes"}
            {totalCount > rows.length && ` · se cargan los ${rows.length} más recientes de ${totalCount}; elige fechas para ver los anteriores`}
          </p>
        )}

        <div className="mt-4">
          {/* Tabla desktop */}
          <div className="liwa-table hidden md:block">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/70 text-slate-400">
                <tr>
                  <th className="text-left px-4 py-3">Línea</th>
                  <th className="text-left px-2 py-3">Máquina</th>
                  <th className="text-left px-2 py-3">Inicio</th>
                  <th className="text-left px-2 py-3">Fin</th>
                  <th className="text-left px-2 py-3">Duración</th>
                  <th className="text-right px-4 py-3">Acción</th>
                </tr>
              </thead>
              <tbody>
                {!loading && filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-slate-400">
                      Sin pendientes para el criterio actual.
                    </td>
                  </tr>
                )}

                {loading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={`sk-${i}`} className="border-t border-slate-800/60">
                      {/* skeletons */}
                    </tr>
                  ))}

                {!loading && filtered.map((r) => (
                  <tr key={r.id} className="border-t border-slate-800/60 hover:bg-slate-900/60 transition">
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 text-xs rounded-lg bg-slate-800 text-slate-200">
                        {r.line_code ?? "—"}
                      </span>
                    </td>
                    <td className="px-2 py-3">{r.startup_gap ? <span className="text-amber-300">Arranque tardío · línea</span> : r.machine_code ?? "—"}</td>
                    <td className="px-2 py-3">{r.started_at ? formatPlantDateTime(r.started_at, r.plant_timezone) : "—"}</td>
                    <td className="px-2 py-3">{r.ended_at ? formatPlantDateTime(r.ended_at, r.plant_timezone) : "—"}</td>
                    <td className="px-2 py-3">
                      <span className={"px-2 py-0.5 rounded-md text-xs " + chipColorByMinutes(r.duration_min)}>
                        {hmsFromMin(r.duration_min)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => router.push(`/pending/${r.id}`)}
                        className="liwa-primary gap-2 text-sm"
                      >
                        Clasificar →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Tarjetas en móvil */}
          <div className="grid gap-3 md:hidden">
            {loading && <p className="py-6 text-center text-sm text-slate-400">Cargando…</p>}
            {!loading && !err && filtered.length === 0 && (
              <p className="rounded-2xl border border-white/10 px-4 py-6 text-center text-sm text-slate-400">
                Sin pendientes para el criterio actual.
              </p>
            )}
            {!loading && filtered.map((r) => (
              <button
                key={r.id}
                onClick={() => router.push(`/pending/${r.id}`)}
                className="grid gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4 text-left active:bg-slate-800"
              >
                <span className="flex items-center gap-2">
                  <span className="rounded-lg bg-slate-800 px-2 py-0.5 text-xs">{r.line_code ?? "—"}</span>
                  <span className="font-semibold">
                    {r.startup_gap ? <span className="text-amber-300">Arranque tardío · línea</span> : r.machine_code ?? "—"}
                  </span>
                  <span className={"ml-auto rounded-md px-2 py-0.5 text-xs " + chipColorByMinutes(r.duration_min)}>
                    {hmsFromMin(r.duration_min)}
                  </span>
                </span>
                <span className="text-sm text-slate-300">
                  {formatPlantDateTime(r.started_at, r.plant_timezone)}
                  <br />
                  {formatPlantDateTime(r.ended_at, r.plant_timezone)}
                </span>
                <span className="liwa-primary justify-center text-sm">Clasificar →</span>
              </button>
            ))}
          </div>
        </div>

        <LearnedCauses />
      </section>
    </main>
  );
}

