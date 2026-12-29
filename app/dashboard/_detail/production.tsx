import { useMemo } from "react";
import { nf } from "@/lib/dashboard";
import { MachineDetail, ProductionDetail, byShift, isLong, pace, scrapBars, scrapOf } from "@/lib/production-detail";
import { axisTop } from "@/lib/pareto";
import Axis from "./Axis";
import { clock, day } from "./format";
import { LevelRow } from "./parts";
import a from "./detail.module.css";

const secondsOf = (d: ProductionDetail) => (Date.parse(d.to) - Date.parse(d.from)) / 1000;
const SCRAP = ["#5cc4ff", "#a78bfa", "#3fe0ee", "#f472b6", "#ffd84d"];
const REST = "#7d8797";

export const machineLabel = (m: MachineDetail, many: boolean) => (many && m.line_code ? `${m.name} ${m.line_code}` : m.name);
export const manyLines = (d: ProductionDetail) => new Set(d.machines.map((m) => m.line_code)).size > 1;

/** Velocidad nominal si todas las máquinas comparten la misma. */
export function sharedNominal(machines: MachineDetail[]) {
  const all = new Set(machines.filter((m) => m.nominal).map((m) => Math.round(m.nominal! * 10)));
  return all.size === 1 ? [...all][0] / 10 : null;
}

/** Color de cada máquina con rechazos. De la sexta en adelante comparten el gris. */
export function scrapSeries(detail: ProductionDetail) {
  const many = manyLines(detail);
  const own = detail.machines.filter((m) => scrapOf(m) > 0);
  const main = new Set([...own].sort((x, y) => scrapOf(y) - scrapOf(x)).slice(0, SCRAP.length).map((m) => m.id));
  const shown = own.filter((m) => main.has(m.id));
  const series = shown.map((m, i) => ({ name: machineLabel(m, many), color: SCRAP[i], machines: [m] }));
  const rest = own.filter((m) => !main.has(m.id));
  if (rest.length) series.push({ name: "Otras", color: REST, machines: rest });
  return series;
}

function Ticks({ values }: { values: [at: number, text: string, goal?: boolean][] }) {
  return <div className={a.ticks} aria-hidden="true">{values.map(([at, text, goal]) => <span key={at} style={{ bottom: `${at * 100}%` }} data-goal={goal}>{text}</span>)}</div>;
}

/** Ritmo en marcha frente al nominal, que es la línea de puntos. */
export function PaceChart({ detail, ticks }: { detail: ProductionDetail; ticks?: boolean }) {
  const seconds = secondsOf(detail);
  const nominal = sharedNominal(detail.machines);
  const { runs, y, marks } = useMemo(() => {
    const values = pace(detail.machines, detail.bins, seconds);
    const known = values.filter((v): v is number => v != null);
    const low = known.length && Math.min(...known) < 0.4 ? 0 : 0.4;
    const high = Math.max(1, ...known) * 1.02;
    const y = (v: number) => 100 * (1 - (v - low) / (high - low));
    const runs: [number, number][][] = [];
    values.forEach((v, i) => {
      if (v == null) return;
      if (!i || values[i - 1] == null) runs.push([]);
      runs[runs.length - 1].push([i + 0.5, y(v)]);
    });
    const marks = low ? [0.4, 0.6, 0.8, 1] : [0, 0.25, 0.5, 0.75, 1];
    return { runs, y, marks };
  }, [detail, seconds]);
  const line = (r: [number, number][]) => r.map(([x, v]) => `${x} ${v.toFixed(2)}`).join("L");
  return (
    <div className={a.chart} data-ticks={ticks}>
      {ticks && <Ticks values={marks.map((v) => [1 - y(v) / 100, nominal ? nf.format(Math.round(v * nominal)) : `${Math.round(v * 100)} %`, v === 1])} />}
      <svg viewBox={`0 0 ${detail.bins} 100`} preserveAspectRatio="none" role="img" aria-label="Ritmo en marcha frente al nominal">
        <defs><linearGradient id="pace" gradientUnits="userSpaceOnUse" x2={detail.bins}><stop stopColor="#8b6cf6" /><stop offset=".5" stopColor="#2b96f5" /><stop offset="1" stopColor="#3fe0ee" /></linearGradient></defs>
        {marks.map((v) => <path key={v} d={`M0 ${y(v)}H${detail.bins}`} className={v === 1 ? a.goal : a.grid} />)}
        {runs.map((r) => (
          <g key={r[0][0]}>
            <path d={`M${r[0][0]} ${y(1)}L${line(r)}L${r[r.length - 1][0]} ${y(1)}z`} className={a.gap} />
            {/* Un tramo suelto se dibuja como un punto */}
            <path d={`M${line(r)}${r.length === 1 ? "h.01" : ""}`} className={a.pace} />
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Agrupación de las barras de rechazos y cómo se dice. */
export function scrapStep(detail: ProductionDetail) {
  const seconds = secondsOf(detail);
  const group = isLong(seconds) ? 1 : 2;
  const minutes = Math.round((seconds / detail.bins) * group / 60);
  return { group, label: minutes >= 1430 ? "cada día" : minutes >= 60 ? `cada ${Math.round(minutes / 60)} h` : `cada ${minutes} min` };
}

/** Unidades rechazadas en cada tramo, apiladas por máquina. */
export function ScrapChart({ detail, ticks }: { detail: ProductionDetail; ticks?: boolean }) {
  const { group } = scrapStep(detail);
  const { bars, top, count } = useMemo(() => {
    const series = scrapSeries(detail);
    const perSeries = series.map((x) => scrapBars(x.machines, detail.bins, group));
    const count = Math.ceil(detail.bins / group);
    const stacks = Array.from({ length: count }, (_, i) => perSeries.map((ms) => ms.reduce((sum, m) => sum + m[i], 0)));
    const top = axisTop(Math.max(0, ...stacks.map((x) => x.reduce((sum, v) => sum + v, 0))));
    const bars = stacks.flatMap((stack, i) => {
      let y = 100;
      return stack.map((v, k) => {
        const h = (v / top) * 100;
        y -= h;
        return v > 0 ? { key: `${i}-${k}`, i, y, h, color: series[k].color, title: `${series[k].name}: ${nf.format(v)}` } : null;
      });
    }).filter((x) => x != null);
    return { bars, top, count };
  }, [detail, group]);
  const marks = [0, 0.2, 0.4, 0.6, 0.8, 1];
  return (
    <div className={a.chart} data-ticks={ticks}>
      {ticks && <Ticks values={marks.map((v) => [v, nf.format(v * top)])} />}
      <svg viewBox={`0 0 ${count} 100`} preserveAspectRatio="none" role="img" aria-label="Unidades rechazadas en el tiempo">
        {(ticks ? marks : [0]).map((v) => <path key={v} d={`M0 ${100 - v * 100}H${count}`} className={a.grid} />)}
        {bars.map((b) => <rect key={b.key} x={b.i + 0.05} y={b.y} width=".9" height={b.h} fill={b.color}><title>{b.title}</title></rect>)}
      </svg>
    </div>
  );
}

export const ChartAxis = ({ detail }: { detail: ProductionDetail }) => (
  <div className={a.chartAxis}><Axis from={detail.from} to={detail.to} zone={detail.timezone} /></div>
);

export function ShiftList({ detail, field }: { detail: ProductionDetail; field: "performance" | "quality" }) {
  const zone = detail.timezone;
  const rows = byShift(detail.shifts, field, isLong(secondsOf(detail)), (t) => day(t, zone), (t) => clock(t, zone));
  if (!rows.length) return null;
  return (
    <section className={`${a.panel} ${a.shifts}`}>
      <h3>Turnos</h3>
      {rows.map((r) => <LevelRow key={r.label} name={r.label} value={r.value} />)}
    </section>
  );
}
