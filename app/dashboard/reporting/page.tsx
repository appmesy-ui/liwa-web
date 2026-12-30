// app/dashboard/reporting/page.tsx
"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import DatesPicker from "@/components/DatesPicker";
import LinePicker from "@/components/LinePicker";
import Screen from "@/components/Screen";
import { downloadCsv } from "@/lib/csv";
import type { TurnoResumenRow } from "@/lib/machine-shift-report";
import { addCalendarDays, plantCalendarDate } from "@/lib/plant-time";
import { StopRow, shiftsCsv, stopsCsv } from "@/lib/reports";
import { useJson } from "../_detail/useDetail";
import { Shifts } from "./Shifts";
import { Stops } from "./Stops";
import s from "../dashboard.module.css";
import a from "../_detail/detail.module.css";
import r from "./reporting.module.css";

type Plant = { id: string; timezone: string | null };
type Report<T> = { rows: T[]; filters: { timezone: string } };
const REPORTS = { turnos: "Turnos", paros: "Paros" } as const;

export default function ReportingPage() {
  const params = useSearchParams();
  const report = params.get("informe") === "paros" ? "paros" : "turnos";
  const [plant, setPlant] = useState<Plant | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    (createClientComponentClient() as any).schema("liwa").from("plants").select("id, timezone").order("name").order("id").limit(1)
      .then(({ data, error: failed }: { data: Plant[] | null; error: unknown }) => {
        if (failed) setError("No se ha podido leer la planta.");
        else if (!data?.length) setError("Aún no hay ninguna planta.");
        else if (!data[0].timezone) setError("Falta la zona horaria de la planta.");
        else setPlant(data[0]);
      });
  }, []);

  const today = plant?.timezone ? plantCalendarDate(Date.now(), plant.timezone) : "";
  const from = params.get("from") ?? (today && addCalendarDays(today, -7));
  const to = params.get("to") ?? today;
  const days = useMemo(() => ({ from, to }), [from, to]);
  const set = (next: Record<string, string>) => {
    const q = new URLSearchParams(window.location.search);
    Object.entries(next).forEach(([k, v]) => q.set(k, v));
    window.history.replaceState(null, "", `?${q}`);
  };

  const query = plant && `${new URLSearchParams({ from, to, plantId: plant.id })}`;
  const shifts = useJson<Report<TurnoResumenRow>>(query && report === "turnos" ? `/api/reporting/turno-resumen?${query}` : null);
  const stops = useJson<Report<StopRow>>(query && report === "paros" ? `/api/reporting/turno-paros?${query}` : null);
  const { data, failed, loading } = report === "turnos" ? shifts : stops;

  const codes = useMemo(() => [...new Set((data?.rows ?? []).map((x) => x.line_code).filter((c): c is string => !!c))].sort(), [data]);
  const active = selected.filter((c) => codes.includes(c));
  const only = <T extends { line_code?: string | null }>(rows: T[]) => (active.length ? rows.filter((x) => active.includes(x.line_code ?? "")) : rows);
  const shiftRows = only(shifts.data?.rows ?? []);
  const stopRows = only(stops.data?.rows ?? []);
  const zone = data?.filters.timezone ?? "";
  const count = report === "turnos" ? shiftRows.length : stopRows.length;
  const problem = error ?? (failed && !loading ? "No se ha podido cargar el informe." : null);

  return (
    <Screen current="/dashboard" className={a.screen}>
      <div className={s.top}>
        <div className={`${s.place} ${r.place}`}>
          <Link href="/dashboard" className={a.back} aria-label="Volver al Dashboard">
            <svg viewBox="0 0 8 12" aria-hidden="true"><path d="M6.5 1.5 2 6l4.5 4.5" /></svg>
          </Link>
          <h1>Informes</h1>
          <div className={s.segments} role="group" aria-label="Informe">
            {(Object.keys(REPORTS) as (keyof typeof REPORTS)[]).map((k) => (
              <button key={k} type="button" aria-pressed={k === report} onClick={() => set({ informe: k })}>{REPORTS[k]}</button>
            ))}
          </div>
        </div>
        <div className={`${s.actions} ${r.actions}`}>
          {today && (
            <DatesPicker days={days} onChange={set} shortcuts={[
              { label: "Hoy", days: { from: today, to: today } },
              { label: "Últimos 7 días", days: { from: addCalendarDays(today, -6), to: today } },
              { label: "Últimos 30 días", days: { from: addCalendarDays(today, -29), to: today } },
            ]} />
          )}
          <LinePicker codes={codes} selected={active} onChange={setSelected} />
          <button type="button" className={s.solid} disabled={!count || loading} onClick={() => downloadCsv(
            `liwa_${report}_${from}_a_${to}.csv`, report === "turnos" ? shiftsCsv(shiftRows, zone) : stopsCsv(stopRows, zone),
          )}>Exportar</button>
        </div>
      </div>
      {problem && <p role="alert" className={`${a.notice} ${r.problem}`}>{problem}</p>}
      <div className={s.content} data-loading={loading && !error} aria-busy={loading && !error}>
        {data && (report === "turnos"
          ? <Shifts key={query} rows={shiftRows} zone={zone} />
          : <Stops key={query} rows={stopRows} zone={zone} />)}
      </div>
    </Screen>
  );
}
