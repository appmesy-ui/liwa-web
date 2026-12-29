import Link from "next/link";
import { duration } from "@/lib/live-view";
import { machineSaid } from "@/lib/machine-cause";
import { StopRow, summarizeStops } from "@/lib/reports";
import { moment, whole } from "../_detail/format";
import { Pages, usePages } from "../_detail/Pages";
import a from "../_detail/detail.module.css";
import r from "./reporting.module.css";

/** Todos los paros de las fechas, el más reciente primero. */
export function Stops({ rows, zone }: { rows: StopRow[]; zone: string }) {
  const pages = usePages(rows, 15);
  if (!rows.length) return <section className={`${a.panel} ${r.none}`}>Sin paros en estas fechas.</section>;
  const t = summarizeStops(rows);
  const figures: [string, number, string?][] = [
    ["Paros", t.count], ["No planificados", t.unplanned, "min"], ["Planificados", t.planned, "min"], ["Sin clasificar", t.pending],
  ];
  return (
    <>
      <div className={r.totals}>
        {figures.map(([name, value, unit]) => (
          <section key={name} className={a.panel}>
            <p>{name}</p>
            <div className={r.big} data-pending={name === "Sin clasificar" && value > 0}>{whole(value)}{unit && <em>{unit}</em>}</div>
          </section>
        ))}
      </div>
      <section className={`${a.panel} ${r.table} ${r.stops}`}>
        <h3>Paros</h3>
        <table>
          <thead><tr><th>Inicio</th><th>Máquina</th><th>Tipo</th><th>Causa</th><th>Nota</th><th>Duración</th></tr></thead>
          <tbody>
            {pages.rows.map((x) => (
              <tr key={x.id}>
                <td>{moment(x.started_at, zone)}</td>
                <td>{x.machine_name ?? x.machine_code ?? "Toda la línea"}<em>{x.line_code}</em></td>
                <td>{x.is_planned == null ? "—" : x.is_planned ? "Planificado" : "No planificado"}</td>
                <td>{x.status === "pending"
                  ? <Link href={`/pending/${encodeURIComponent(x.id)}`} className={r.pending}>Sin clasificar</Link>
                  : x.level3 ?? x.level2 ?? x.level1 ?? "—"}</td>
                <td data-empty={!machineSaid(x.notes)}>{machineSaid(x.notes) ?? "—"}</td>
                <td>{x.duration_min == null ? "En curso" : duration(x.duration_min * 60)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pages {...pages} />
      </section>
    </>
  );
}
