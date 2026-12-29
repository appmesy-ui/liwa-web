import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import TopNav from "@/components/TopNav";
import { font } from "@/lib/font";
import { Period, RANGES, Range, rangeOf } from "@/lib/ranges";
import s from "../dashboard.module.css";
import a from "./detail.module.css";

/** Marco común de los detalles del Dashboard: menú, título y periodo. */
export default function DetailScreen({ title, note, actions, period, choose, loading, children }: {
  title: string; note?: string | null; actions?: ReactNode; period: Period | null; choose: (range: Range) => void; loading: boolean; children: ReactNode;
}) {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    createClientComponentClient().auth.getSession()
      .then(({ data }) => setEmail(data.session?.user?.email ?? null))
      .catch(() => {});
  }, []);
  const current = period && rangeOf(period);
  return (
    <div className={`${font.className} ${s.screen} ${a.screen}`} data-full-bleed>
      <TopNav current="/dashboard" email={email} />
      <div className={s.main}>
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
      </div>
    </div>
  );
}
