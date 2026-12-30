import OeeRing from "@/components/OeeRing";
import { pct } from "@/lib/dashboard";
import { TurnoResumenRow, summarizeMachineShiftRows } from "@/lib/machine-shift-report";
import { clock, moment, whole } from "../_detail/format";
import { Pages, usePages } from "../_detail/Pages";
import a from "../_detail/detail.module.css";
import r from "./reporting.module.css";

const percent = (v: number | null) => (v == null ? "—" : `${pct(v)} %`);
const h1 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hours = (min: number) => `${h1.format(min / 60)} h`;

const Figures = ({ items }: { items: [string, string][] }) => (
  <dl className={r.pairs}>{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
);

/** Un turno por fila, con la suma de sus máquinas. */
export function Shifts({ rows, zone }: { rows: TurnoResumenRow[]; zone: string }) {
  const pages = usePages(rows, 20);
  if (!rows.length) return <section className={`${a.panel} ${r.none}`}>Sin turnos en estas fechas.</section>;
  const t = summarizeMachineShiftRows(rows);
  return (
    <>
      <div className={r.cards}>
        <section className={`${a.panel} ${r.oee}`}>
          <OeeRing value={t.avg_oee} />
          <Figures items={[["Disponibilidad", percent(t.avg_availability)], ["Rendimiento", percent(t.avg_performance)], ["Calidad", percent(t.avg_quality)]]} />
        </section>
        <section className={a.panel}>
          <h3>Unidades terminadas</h3>
          <div className={r.big}>{t.total_units_finished == null ? "—" : whole(t.total_units_finished)}</div>
          {t.total_units_finished == null && <p className={r.hint}>Falta indicar la última máquina de la línea en Configuración.</p>}
          <Figures items={[["Buenas, suma de máquinas", whole(t.total_units_good)], ["Rechazos, suma de máquinas", whole(t.total_units_scrap)]]} />
        </section>
        <section className={a.panel}>
          <h3>Tiempo de máquina en marcha</h3>
          <div className={r.big}>{whole(t.total_run_machine_min / 60)}<em>h</em></div>
          <Figures items={[["Planificado", hours(t.total_planned_machine_min)], ["Paros no planificados", hours(t.total_recorded_unplanned_machine_stop_min)]]} />
        </section>
      </div>
      <section className={`${a.panel} ${r.table}`}>
        <h3>Turnos</h3>
        <table>
          <thead><tr><th>Turno</th><th>Disp.</th><th>Rend.</th><th>Calidad</th><th>OEE</th><th>Terminadas</th><th>Rechazos</th><th>Planificado</th><th>En marcha</th><th>Paros</th></tr></thead>
          <tbody>
            {pages.rows.map((x) => (
              <tr key={`${x.shift_instance_id}-${x.line_code}`}>
                <td>{moment(x.shift_start, zone)} a {clock(x.shift_end, zone)}<em>{x.line_code}</em></td>
                <td data-label="Disp.">{percent(x.availability)}</td>
                <td data-label="Rend.">{percent(x.performance)}</td>
                <td data-label="Calidad">{percent(x.quality)}</td>
                <td data-label="OEE"><b>{percent(x.oee)}</b></td>
                <td data-label="Terminadas">{x.units_finished == null ? "—" : whole(x.units_finished)}</td>
                <td data-label="Rechazos">{whole(x.units_scrap)}</td>
                <td data-label="Planificado" data-extra>{hours(x.planned_machine_min)}</td>
                <td data-label="En marcha">{hours(x.run_machine_min)}</td>
                <td data-label="Paros">{whole(x.recorded_unplanned_machine_event_count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pages {...pages} />
      </section>
    </>
  );
}
