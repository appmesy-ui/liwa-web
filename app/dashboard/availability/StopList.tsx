import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { nf } from "@/lib/dashboard";
import { duration } from "@/lib/live-view";
import type { Period } from "@/lib/ranges";
import { moment } from "../_detail/format";
import { Chevron } from "../_detail/parts";
import d from "../dashboard.module.css";
import a from "../_detail/detail.module.css";

type Stop = {
  id: string;
  started_at: string;
  ended_at: string | null;
  duration_s: number | null;
  line_code: string | null;
  machine_id: string | null;
  machine_code: string | null;
  plant_timezone: string | null;
  state: "pending" | "classified" | null;
  n2_name: string | null;
  n3_name: string | null;
};

const FILTERS = { all: "Todos", pending: "Sin clasificar", classified: "Clasificados" } as const;
type Filter = keyof typeof FILTERS;
const SIZES = [10, 15, 20, 30, 50];

async function read(period: Period, filter: Filter, limit: number, offset = 0) {
  const q = new URLSearchParams({ ...period, limit: String(limit), offset: String(offset) });
  if (filter !== "all") q.set("state", filter);
  const json = await (await fetch(`/api/downtimes?${q}`, { cache: "no-store" })).json();
  if (!json?.ok) throw new Error(json?.error);
  return { rows: (json.rows ?? []) as Stop[], total: Number(json.total_count ?? 0) };
}

function Row({ stop, name }: { stop: Stop; name: string }) {
  const [open, setOpen] = useState(false);
  const cause = stop.n3_name && stop.n3_name !== stop.n2_name ? stop.n3_name : null;
  const at = (value: string) => moment(value, stop.plant_timezone);
  return (
    <>
      <tr>
        <td>{at(stop.started_at)}</td>
        <td><b>{name}</b>{stop.line_code && <em>{stop.line_code}</em>}</td>
        <td data-empty={!stop.n2_name}>{stop.n2_name ?? "—"}</td>
        <td data-empty={!cause}>{cause ?? "—"}</td>
        <td>{stop.duration_s == null ? "En curso" : duration(stop.duration_s)}</td>
        <td>
          {stop.state === "pending"
            ? <Link href={`/pending/${encodeURIComponent(stop.id)}`} className={a.link}>Clasificar</Link>
            : <span>{stop.state === "classified" ? "Clasificado" : "—"}</span>}
          <button type="button" aria-expanded={open} aria-label={`Detalle del paro de ${name}`} onClick={() => setOpen(!open)}><Chevron open={open} /></button>
        </td>
      </tr>
      {open && (
        <tr className={a.detail}>
          <td colSpan={6}>
            <dl>
              <div><dt>Inicio</dt><dd>{at(stop.started_at)}</dd></div>
              <div><dt>Fin</dt><dd>{stop.ended_at ? at(stop.ended_at) : "En curso"}</dd></div>
              <div><dt>Segundos</dt><dd>{stop.duration_s == null ? "—" : nf.format(stop.duration_s)}</dd></div>
              <div><dt>Identificador</dt><dd>{stop.id}</dd></div>
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}

/** Lista de paros del periodo. Los contadores son los filtros. */
export default function StopList({ period, names }: { period: Period; names: Map<string, string> }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(0);
  const [counts, setCounts] = useState<Partial<Record<Filter, number>>>({});
  const [rows, setRows] = useState<Stop[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);

  // El filtro también va en la dirección, para poder compartirla
  useEffect(() => {
    const state = new URLSearchParams(window.location.search).get("state");
    if (state === "pending" || state === "classified") setFilter(state);
  }, []);
  const choose = (next: Filter) => {
    setFilter(next);
    setPage(0);
    const url = new URL(window.location.href);
    if (next === "all") url.searchParams.delete("state");
    else url.searchParams.set("state", next);
    window.history.replaceState(null, "", url);
  };

  useEffect(() => {
    let alive = true;
    setPage(0);
    setCounts({});
    for (const f of Object.keys(FILTERS) as Filter[]) {
      read(period, f, 1).then(({ total }) => alive && setCounts((c) => ({ ...c, [f]: total }))).catch(() => {});
    }
    return () => { alive = false; };
  }, [period]);

  useEffect(() => {
    let alive = true;
    read(period, filter, size, page * size)
      .then((next) => {
        if (!alive) return;
        setRows(next.rows);
        setTotal(next.total);
        setError(false);
      })
      .catch(() => {
        if (!alive) return;
        setRows([]);
        setTotal(0);
        setError(true);
      });
    return () => { alive = false; };
  }, [period, filter, size, page]);

  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <section className={`${a.panel} ${a.list}`}>
      <div className={a.head}>
        <h3>Paros</h3>
        <div className={`${d.segments} ${a.filters}`} role="group" aria-label="Estado">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <button key={f} type="button" aria-pressed={f === filter} onClick={() => choose(f)}>
              {FILTERS[f]}<em>{counts[f] == null ? "" : nf.format(counts[f]!)}</em>
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert">No se han podido cargar los paros.</p>}
      {rows && !error && !rows.length && <p>Sin paros en este periodo.</p>}
      {rows && rows.length > 0 && (
        <>
          <table>
            <thead><tr><th>Inicio</th><th>Máquina</th><th>Tipo</th><th>Causa</th><th>Duración</th><th>Estado</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}><Row stop={r} name={names.get(r.machine_id ?? "") ?? r.machine_code ?? "Toda la línea"} /></Fragment>
              ))}
            </tbody>
          </table>
          <div className={a.pages}>
            <span>{nf.format(page * size + 1)} a {nf.format(page * size + rows.length)} de {nf.format(total)}</span>
            <div>
              <select aria-label="Filas por página" value={size} onChange={(e) => { setPage(0); setSize(Number(e.target.value)); }}>
                {SIZES.map((n) => <option key={n} value={n}>{n} filas</option>)}
              </select>
              <select aria-label="Página" value={page} onChange={(e) => setPage(Number(e.target.value))}>
                {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>Página {i + 1} de {pages}</option>)}
              </select>
              <button type="button" className={a.link} disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
              <button type="button" className={a.link} disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Siguiente</button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
