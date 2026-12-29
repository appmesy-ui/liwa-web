import { ReactNode } from "react";
import Link from "next/link";
import Screen from "@/components/Screen";
import { Period, RANGES, Range, rangeOf } from "@/lib/ranges";
import s from "../dashboard.module.css";
import a from "./detail.module.css";

/** Marco común de los detalles del Dashboard: menú, título y periodo. */
export default function DetailScreen({ title, note, actions, period, choose, loading, children }: {
  title: string; note?: string | null; actions?: ReactNode; period: Period | null; choose: (range: Range) => void; loading: boolean; children: ReactNode;
}) {
  const current = period && rangeOf(period);
  return (
    <Screen current="/dashboard" className={a.screen}>
      <div className={s.top}>
        <div className={s.place}>
          <Link href="/dashboard" className={a.back} aria-label="Volver al Dashboard">
            <svg viewBox="0 0 8 12" aria-hidden="true"><path d="M6.5 1.5 2 6l4.5 4.5" /></svg>
          </Link>
          <h1>{title}</h1>
          {note && <span className={s.soft}>{note}</span>}
        </div>
        <div className={s.actions}>
          {actions}
          <div className={s.segments} role="group" aria-label="Periodo">
            {(Object.keys(RANGES) as Range[]).map((r) => (
              <button key={r} type="button" aria-pressed={r === current} onClick={() => choose(r)}>{RANGES[r].label}</button>
            ))}
          </div>
        </div>
      </div>
      <div className={s.content} data-loading={loading} aria-busy={loading}>{children}</div>
    </Screen>
  );
}
