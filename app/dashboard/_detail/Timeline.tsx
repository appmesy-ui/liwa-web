import { Fragment, ReactNode, useMemo } from "react";
import { duration } from "@/lib/live-view";
import { Lane, stoppedShare } from "@/lib/stop-timeline";
import { isLong } from "@/lib/production-detail";
import Axis from "./Axis";
import { clock } from "./format";
import a from "./detail.module.css";

const KINDS = [
  ["No planificado", a.unplanned],
  ["Planificado", a.planned],
  ["Sin clasificar", a.pending],
] as const;
const HOUR = 3600;

function LaneChart({ lane, seconds, from, zone }: { lane: Lane; seconds: number; from: number; zone?: string | null }) {
  const long = isLong(seconds);
  const bins = seconds > 10 * 24 * HOUR ? 180 : 168;
  const paths = useMemo(() => {
    if (!long) return null;
    const d = ["", "", ""];
    stoppedShare(lane.stops, seconds, bins).forEach((share, i) => {
      let y = 100;
      share.forEach((part, kind) => {
        if (part <= 0) return;
        y -= part * 100;
        d[kind] += `M${i} ${y.toFixed(1)}h.86v${(part * 100).toFixed(1)}h-.86z`;
      });
    });
    return d;
  }, [lane, seconds, bins, long]);

  const total = lane.stops.reduce((sum, s) => sum + s[1], 0);
  return (
    <svg
      className={a.lane} data-long={long} preserveAspectRatio="none" viewBox={long ? `0 0 ${bins} 100` : `0 0 ${seconds} 100`}
      role="img" aria-label={`${lane.name}: ${lane.stops.length} paros, ${duration(Math.floor(total / 60) * 60)}`}
    >
      {paths
        ? paths.map((d, kind) => d && <path key={kind} d={d} className={KINDS[kind][1]} />)
        : lane.stops.map(([start, length, kind], i) => (
            // El trazo asegura que un paro de segundos también se vea
            <rect key={i} x={start} width={length} height="100" className={KINDS[kind][1]}>
              <title>{`${lane.name}, ${clock(from + start * 1000, zone)}, ${duration(length)}`}</title>
            </rect>
          ))}
    </svg>
  );
}

/** Cuándo paró cada máquina. En rangos largos, la altura es la parte de cada tramo que estuvo parada. Lo que se añade dentro comparte el eje. */
export default function Timeline({ lanes, from, to, zone, children }: {
  lanes: Lane[]; from: string; to: string; zone?: string | null; children?: ReactNode;
}) {
  const start = Date.parse(from);
  const seconds = (Date.parse(to) - start) / 1000;
  const long = isLong(seconds);
  const many = new Set(lanes.map((l) => l.line_code)).size > 1;
  return (
    <section className={a.panel}>
      <div className={a.head}>
        <h3>Cronología</h3>
        <div className={a.legend}>{KINDS.map(([name, cls]) => <span key={name} className={cls}>{name}</span>)}</div>
      </div>
      <div className={a.lanes}>
        {lanes.map((lane, i) => (
          <Fragment key={lane.id}>
            {many && lane.line_code !== lanes[i - 1]?.line_code && <h4>{lane.line_code ? `Línea ${lane.line_code}` : "Sin línea"}</h4>}
            <span className={a.laneName} title={lane.name}><b>{lane.name}</b><abbr>{lane.code}</abbr></span>
            <LaneChart lane={lane} seconds={seconds} from={start} zone={zone} />
          </Fragment>
        ))}
        {children}
        <span className={a.unit}>{long && !children && "Parte parada"}</span>
        <Axis from={from} to={to} zone={zone} />
      </div>
    </section>
  );
}
