import { Fragment } from "react";
import { clock, day } from "@/app/dashboard/_detail/format";
import { Chevron } from "@/app/dashboard/_detail/parts";
import { PendingStop, stopLength } from "@/lib/pending";
import p from "./pending.module.css";

export function StopRows({ stops, current, onOpen }: { stops: PendingStop[]; current: string | null; onOpen: (id: string) => void }) {
  let last = "";
  return (
    <>
      {stops.map((r) => {
        const date = r.started_at ? day(r.started_at, r.plant_timezone) : "";
        const heading = date !== last;
        last = date;
        return (
          <Fragment key={r.id}>
            {heading && <h2 className={p.day}>{date}</h2>}
            <button type="button" className={p.item} aria-current={r.id === current || undefined} onClick={() => onOpen(r.id)}>
              <time>{r.started_at ? clock(r.started_at, r.plant_timezone) : "—"}</time>
              <span>
                <b data-gap={r.startup_gap || undefined}>{r.startup_gap ? "Arranque tardío" : r.machine_name ?? "—"}{r.line_code && <em>{r.line_code}</em>}</b>
                <small data-none={!r.said}>{r.startup_gap ? "Línea completa" : r.said ?? "Sin causa indicada"}</small>
              </span>
              <strong>{stopLength(r.duration_s).map(([n, unit]) => `${n} ${unit}`).join(" ") || "—"}</strong>
              <Chevron />
            </button>
          </Fragment>
        );
      })}
    </>
  );
}
