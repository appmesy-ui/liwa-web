// app/dashboard/live/page.tsx
"use client";

import Link from "next/link";
import { CSSProperties, useEffect, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import OeeRing from "@/components/OeeRing";
import TopNav from "@/components/TopNav";
import { KpiRow, clamp01, level, nf, pct, total, totals } from "@/lib/dashboard";
import { font } from "@/lib/font";
import type { MachineState } from "@/lib/live-machines";
import { LiveMachine, duration, groupByLine, minutes, silence } from "@/lib/live-view";
import { formatPlantDateTime } from "@/lib/plant-time";
import s from "../dashboard.module.css";
import l from "./live.module.css";

const REFRESH_MS = 10_000;

type LiveRow = KpiRow & { line_code: string; units_good: number; units_scrap: number };

type LiveShift = {
  id: string;
  name: string;
  shift_date: string | null;
  starts_at: string;
  ends_at: string;
  timezone: string;
  lines: string[];
};

type Live = {
  now: string;
  timezone: string;
  plant_name: string;
  shifts: LiveShift[];
  rows: LiveRow[];
  machines: LiveMachine[];
};

const STATES: Record<MachineState, string> = {
  run: "En marcha",
  stop: "Parada",
  stale: "Sin datos",
  waiting: "Esperando datos",
  no_shift: "Sin turno",
};

const METRICS = [
  ["availability", "Disponibilidad"],
  ["performance", "Rendimiento"],
  ["quality", "Calidad"],
] as const;

const speed = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });

function clock(value: string, zone: string, seconds = false) {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: zone, hour: "2-digit", minute: "2-digit", second: seconds ? "2-digit" : undefined, hourCycle: "h23",
  }).format(new Date(value));
}

const day = (date: string) =>
  new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

function Shift({ shift, now, named }: { shift: LiveShift; now: string; named: boolean }) {
  const length = (Date.parse(shift.ends_at) - Date.parse(shift.starts_at)) / 1000;
  const elapsed = (Date.parse(now) - Date.parse(shift.starts_at)) / 1000;
  const progress = length > 0 ? clamp01(elapsed / length) : 0;
  return (
    <div className={l.shift} title={`${formatPlantDateTime(shift.starts_at, shift.timezone)} a ${formatPlantDateTime(shift.ends_at, shift.timezone)}`}>
      {named && <span className={l.shiftName}>{shift.name}{shift.lines.length > 0 && <em>{shift.lines.join(", ")}</em>}</span>}
      <span>{clock(shift.starts_at, shift.timezone)}</span>
      <div className={l.run} role="progressbar" aria-label={`Avance de ${shift.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <i style={{ width: `${progress * 100}%` }} />
      </div>
      <span>{clock(shift.ends_at, shift.timezone)}</span>
      <span className={l.elapsed}><b>{minutes(elapsed)}</b> de {duration(length)} · {pct(progress)} %</span>
    </div>
  );
}

function Machine({ m, zone }: { m: LiveMachine; zone: string }) {
  const name = m.name || m.code;
  const detail = [name !== m.code && m.code, m.line_code ?? "Sin línea", m.is_output && "Última"].filter(Boolean).join(" · ");
  return (
    <article className={l.machine} data-state={m.state}>
      <div className={l.state}>
        <i />
        {STATES[m.state]}
        {m.last_at && m.age_sec != null && (
          <small title={`Último dato ${clock(m.last_at, zone, true)}`}>hace {minutes(Math.max(1, m.age_sec))}</small>
        )}
      </div>
      <h3 title={name}>{name}</h3>
      <p>{detail}</p>
      <div className={l.speed}>{m.speed_u_min == null ? "—" : speed.format(m.speed_u_min)}<em>u/min</em></div>
      <dl>
        <div><dt>Buenas</dt><dd>{nf.format(m.units_good)}</dd></div>
        <div><dt>Scrap</dt><dd>{nf.format(m.units_scrap)}</dd></div>
      </dl>
    </article>
  );
}

export default function LivePage() {
  const [info, setInfo] = useState<Live | null>(null);
  const [error, setError] = useState(false);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    createClientComponentClient().auth.getSession()
      .then(({ data }) => setEmail(data.session?.user?.email ?? null))
      .catch(() => {});
  }, []);

  // Refresco cada 10 s, solo con la pestaña a la vista y sin solapar peticiones.
  useEffect(() => {
    let cancelled = false;
    let busy = false;

    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const json = await (await fetch("/api/live-kpis", { cache: "no-store" })).json();
        if (!json?.ok) throw new Error(json?.error);
        if (cancelled) return;
        setInfo(json);
        setError(false);
      } catch {
        // Se mantiene lo último que se vio, con el aviso de que no se actualiza.
        if (!cancelled) setError(true);
      } finally {
        busy = false;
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

  const shifts = info?.shifts ?? [];
  const rows = info?.rows ?? [];
  const machines = info?.machines ?? [];
  const zone = info?.timezone || "UTC";
  const silent = machines.filter((m) => m.state === "stale");
  const lastAt = machines.reduce<string | null>((max, m) => (m.last_at && (!max || m.last_at > max) ? m.last_at : max), null);
  const sum = rows.some((r) => r.oee != null || r.availability != null) ? totals(rows) : null;
  const groups = groupByLine(machines);
  const finished = total(rows, "units_finished_shift");
  const outputs = rows.filter((r) => r.output_machine);
  const missing = rows.filter((r) => !r.output_machine);

  const [only] = shifts;
  const title = !info ? "Live" : !shifts.length ? "Sin turno en curso" : shifts.length === 1 ? only.name : `${shifts.length} turnos en curso`;
  const place = info && [
    [info.plant_name, shifts.length === 1 && only.lines.join(", ")].filter(Boolean).join(", "),
    only?.shift_date && day(only.shift_date),
  ].filter(Boolean).join(" · ");

  return (
    <div className={`${font.className} ${s.screen} ${l.screen}`} data-full-bleed>
      <TopNav current="/dashboard/live" email={email} />
      <div className={s.main}>
        <div className={s.top}>
          <div className={s.place}>
            <i className={l.pulse} data-off={!info || error || !shifts.length} />
            <h1>{title}</h1>
            {place && <span className={s.soft}>{place}</span>}
          </div>
          {info && (
            <span className={l.fresh}>
              Actualizado {clock(info.now, zone, true)} · {lastAt ? `Último dato de planta ${clock(lastAt, zone, true)}` : "Sin datos de planta en este turno"}
            </span>
          )}
        </div>

        <div className={l.shifts}>
          {info && shifts.map((shift) => <Shift key={shift.id} shift={shift} now={info.now} named={shifts.length > 1} />)}
        </div>

        {error && (
          <div role="alert" className={l.notice} data-error>
            {info
              ? <><b>No se están actualizando los datos.</b> Los de abajo son los últimos recibidos.</>
              : <b>No se han podido cargar los datos. Se vuelve a intentar cada 10 segundos.</b>}
          </div>
        )}
        {silent.length > 0 && (
          <div role="status" className={l.notice}>
            <b>
              {silent.length === 1 ? "Una máquina no envía datos: " : `${silent.length} máquinas no envían datos: `}
              {silent.map((m) => `${m.code} (${silence(m)})`).join(", ")}.
            </b>{" "}
            Mientras no lleguen, ese tiempo cuenta como parado.
          </div>
        )}

        {groups.map(([line, list]) => (
          <section key={line ?? ""} className={l.line} aria-label={line ? `Máquinas de ${line}` : "Máquinas sin línea"}>
            {groups.length > 1 && <h2>{line ? `Línea ${line}` : "Sin línea"}</h2>}
            <div className={l.machines} style={{ "--n": Math.min(6, Math.max(3, list.length)) } as CSSProperties}>
              {list.map((m) => <Machine key={m.id} m={m} zone={zone} />)}
            </div>
          </section>
        ))}
        {info && !machines.length && (
          <div className={l.notice}>
            <Link href="/settings?tab=machines" className={s.link}>Da de alta las máquinas en Configuración</Link>, con el mismo código que usa el gateway.
          </div>
        )}

        <section className={l.overview}>
          <OeeRing value={sum?.oee ?? null} label="Turno actual" />
          <div className={l.figures}>
            {METRICS.map(([key, name]) => {
              const value = sum?.[key];
              const { label, tone } = level(value);
              return (
                <div key={key} className={s.metric} data-empty={value == null} data-tone={value == null ? undefined : tone}>
                  <span className={s.name}>{name}</span>
                  {value != null && <span className={s.level}>{label}</span>}
                  <span className={s.value}>{value == null ? "—" : <>{pct(value)}<em>%</em></>}</span>
                  <span className={s.bar}><i style={{ width: `${clamp01(value) * 100}%` }} /></span>
                </div>
              );
            })}
          </div>
          <div className={`${s.card} ${l.done}`} title="Buenas que salen de la última máquina de cada línea">
            <h3>Unidades terminadas</h3>
            <strong>{finished == null ? "—" : nf.format(finished)}</strong>
            <p>Turno actual{outputs.length > 0 && `, ${outputs.map((r) => `${r.line_code}\u00a0·\u00a0${r.output_machine}`).join(", ")}`}</p>
            {missing.length > 0 && (
              <Link href="/settings?tab=machines" className={s.link}>Indica la última máquina de {missing.map((r) => r.line_code).join(", ")}</Link>
            )}
          </div>
        </section>

        <section className={`${s.lines} ${l.table}`}>
          <h3>Líneas</h3>
          {!rows.length ? (
            <p>{info ? "Sin datos de producción en el turno actual" : "\u00a0"}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Línea</th>
                  <th>Disponibilidad</th>
                  <th>Rendimiento</th>
                  <th>Calidad</th>
                  <th>OEE</th>
                  <th>Planificado</th>
                  <th>Terminadas</th>
                  <th>Buenas, suma máq.</th>
                  <th>Scrap, suma máq.</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const percent = (n: number | null) => (n == null ? "—" : `${pct(n)} %`);
                  return (
                    <tr key={r.line_code}>
                      <td>{r.line_code}</td>
                      <td data-label="Disponibilidad">{percent(r.availability)}</td>
                      <td data-label="Rendimiento">{percent(r.performance)}</td>
                      <td data-label="Calidad">{percent(r.quality)}</td>
                      <td data-label="OEE">{percent(r.oee)}</td>
                      <td data-label="Planificado">{r.planned_runtime_sec ? minutes(r.planned_runtime_sec) : "—"}</td>
                      <td data-label="Terminadas">{r.units_finished_shift == null ? "—" : nf.format(r.units_finished_shift)}</td>
                      <td data-label="Buenas, suma máq.">{nf.format(r.units_good)}</td>
                      <td data-label="Scrap, suma máq.">{nf.format(r.units_scrap)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
