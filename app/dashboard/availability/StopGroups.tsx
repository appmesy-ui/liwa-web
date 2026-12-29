import { useState } from "react";
import Link from "next/link";
import { NO_CAUSE } from "@/lib/stop-breakdown";
import type { StopGroup, StopType } from "@/lib/stop-breakdown";
import { stops, whole } from "./format";
import a from "./availability.module.css";

const SHOWN = 6;

export const Chevron = ({ open }: { open?: boolean }) => (
  <svg className={a.chevron} data-open={open} viewBox="0 0 8 12" aria-hidden="true"><path d="M1.5 1.5 6 6l-4.5 4.5" /></svg>
);

function TypeRow({ type, first }: { type: StopType; first: boolean }) {
  const [open, setOpen] = useState(first);
  const [all, setAll] = useState(false);
  // Si sobra una sola causa, se enseña en vez de esconderla.
  const shown = all || type.causes.length <= SHOWN + 1 ? type.causes : type.causes.slice(0, SHOWN);
  const detail = !type.unclassified && !(type.causes.length === 1 && type.causes[0].name === type.name);
  const figures = (
    <>
      <small>{whole(type.minutes)} min · {stops(type.count)}</small>
      <strong>{whole(type.pct)} %</strong>
    </>
  );
  const bar = <span className={a.bar}><i style={{ width: `${type.pct}%` }} /></span>;
  if (!detail) {
    return (
      <div className={a.type} data-pending={type.unclassified}>
        <div className={a.row}>
          <span>{type.name}</span>
          {type.unclassified && <Link href="/pending" className={a.link}>Clasificar</Link>}
          {figures}
        </div>
        {bar}
      </div>
    );
  }
  return (
    <div className={a.type}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={a.row}><Chevron open={open} /><span>{type.name}</span>{figures}</span>
        {bar}
      </button>
      {open && (
        <ul className={a.causes} title={`% sobre el tiempo de ${type.name}`}>
          {shown.map((c) => (
            <li key={c.name}>
              <span className={a.row} data-none={c.name === NO_CAUSE}>
                <span>{c.name}</span>
                <small>{whole(c.minutes)} min · {stops(c.count)}</small>
                <strong>{whole(c.pct)} %</strong>
              </span>
              <span className={a.bar}><i style={{ width: `${c.pct}%` }} /></span>
            </li>
          ))}
          {shown.length < type.causes.length && (
            <li><button type="button" className={a.link} onClick={() => setAll(true)}>Ver {type.causes.length - shown.length} causas más</button></li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Minutos parados de un grupo, por tipo y, al abrirlo, por causa. */
export default function StopGroupCard({ title, hint, tone, group }: { title: string; hint: string; tone: "unplanned" | "planned"; group?: StopGroup }) {
  return (
    <section className={a.panel} data-tone={tone}>
      <div className={a.total}>
        <div><h3>{title}</h3><p>{hint}</p></div>
        <div><b>{group ? <>{whole(group.minutes)}<em>min</em></> : "—"}</b><p>{group ? stops(group.count) : "\u00a0"}</p></div>
      </div>
      {group?.types.map((t, i) => <TypeRow key={t.name} type={t} first={i === 0} />)}
    </section>
  );
}
