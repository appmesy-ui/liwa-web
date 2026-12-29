import Link from "next/link";
import { KpiRow, clamp01, level, lineCode, pct } from "@/lib/dashboard";
import type { Period } from "@/lib/ranges";
import type { Metric } from "./useLines";
import a from "./detail.module.css";

export const Chevron = ({ open }: { open?: boolean }) => (
  <svg className={a.chevron} data-open={open} viewBox="0 0 8 12" aria-hidden="true"><path d="M1.5 1.5 6 6l-4.5 4.5" /></svg>
);

/** La cifra del indicador y cuánto falta hasta el 100 %. */
export function Summary({ value, failed, ready, error, good, lost }: {
  value: number | null; failed: boolean; ready: boolean; error: string; good: string; lost: string;
}) {
  const { label, tone } = level(value);
  return (
    <section className={a.summary} data-tone={value == null ? undefined : tone}>
      <div className={a.big}>{value == null ? "—" : <>{pct(value)}<em>%</em></>}</div>
      <div>
        <p className={a.level} role={failed ? "alert" : undefined}>
          {value != null ? label : failed ? error : ready ? "Sin datos en este periodo." : "\u00a0"}
        </p>
        <div className={a.split}>
          {value != null && <i style={{ flexGrow: value }} />}
          <i style={{ flexGrow: value == null ? 1 : 1 - value }} data-empty={value == null} />
        </div>
        <div className={a.caption}>
          <span>{good}</span>
          <span>{lost} <b>{value == null ? "—" : `${pct(1 - value)} %`}</b></span>
        </div>
      </div>
    </section>
  );
}

/** Un nombre, su barra con el color del nivel y su porcentaje. */
export function LevelRow({ name, value, note }: { name: string; value: number | null; note?: string | null }) {
  return (
    <div className={a.line} data-tone={value == null ? undefined : level(value).tone}>
      <span className={a.lineName}>{name}</span>
      <span className={a.bar}>{value != null && <i style={{ width: `${clamp01(value) * 100}%` }} />}</span>
      {note !== undefined && <small>{note}</small>}
      <span className={a.lineValue}>{value == null ? "—" : `${pct(value)} %`}</span>
    </div>
  );
}

export function LineList({ lines, metric, period }: { lines: KpiRow[]; metric: Metric; period: Period }) {
  return (
    <section className={a.panel}>
      <h3>Líneas</h3>
      {lines.map((r) => (
        <Link
          key={lineCode(r)} className={a.line} data-tone={level(r[metric]).tone}
          href={`/dashboard/line/${encodeURIComponent(r.line_code!)}?${new URLSearchParams(period)}`}
        >
          <span>{lineCode(r)}</span>
          <span className={a.bar}><i style={{ width: `${clamp01(r[metric]) * 100}%` }} /></span>
          <span className={a.lineValue}>{pct(r[metric])} %</span>
          <Chevron />
        </Link>
      ))}
    </section>
  );
}
