import { useEffect, useRef, useState } from "react";
import { pct } from "@/lib/dashboard";
import { ParetoMetric, axisTop, pareto } from "@/lib/pareto";
import type { Period } from "@/lib/ranges";
import type { StopGroup } from "@/lib/stop-breakdown";
import { whole } from "../_detail/format";
import { Chevron } from "../_detail/parts";
import d from "../dashboard.module.css";
import a from "../_detail/detail.module.css";

const HEIGHT = 250;
const TOP = 14;
const LEFT = 48;
const RIGHT = 54;

/** Pareto de los paros no planificados que ya tienen causa: por tipo y, al pulsar uno, por sus causas. */
export default function Pareto({ period, lines, all, onClose }: { period: Period; lines: string[]; all?: StopGroup; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [metric, setMetric] = useState<ParetoMetric>("minutes");
  const [line, setLine] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [byLine, setByLine] = useState<{ line: string; group?: StopGroup } | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    const seen = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (plot.current) seen.observe(plot.current);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (!line) return;
    let alive = true;
    fetch(`/api/stop-breakdown?${new URLSearchParams({ ...period, line })}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => alive && setByLine({ line, group: json?.ok ? json.unplanned : undefined }))
      .catch(() => alive && setByLine({ line }));
    return () => { alive = false; };
  }, [line, period]);

  const loading = !!line && byLine?.line !== line;
  const group = line ? (loading ? undefined : byLine?.group) : all;
  const types = (group?.types ?? []).filter((t) => !t.unclassified);
  const type = types.find((t) => t.name === picked);
  const rows = pareto(type ? type.causes : types, metric);
  const bars = rows.slice(0, width < 600 ? 4 : 8);
  const top = axisTop(rows[0]?.[metric] ?? 0);
  const step = (width - LEFT - RIGHT) / Math.max(1, bars.length);
  const bar = Math.min(150, step * 0.6);
  const y = (share: number) => TOP + (HEIGHT - TOP) * (1 - share);
  const x = (i: number) => LEFT + step * (i + 0.5);
  const open = (name: string) => { if (!type) setPicked(name); };

  return (
    <dialog ref={dialog} className={a.sheet} aria-label="Pareto de paros" onClose={onClose} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <div className={a.sheetBody}>
        <div className={a.head}>
          <h2>Pareto de paros</h2>
          <button type="button" className={a.close} aria-label="Cerrar" onClick={() => dialog.current?.close()}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m1 1 10 10M11 1 1 11" /></svg>
          </button>
        </div>
        <div className={a.controls}>
          <div className={a.trail}>
            {type ? <><button type="button" className={a.link} onClick={() => setPicked(null)}>Tipos</button><Chevron /><b>{type.name}</b></> : <b>Tipos</b>}
            {lines.length > 1 ? (
              <select aria-label="Línea" value={line} onChange={(e) => { setLine(e.target.value); setPicked(null); }}>
                <option value="">Total planta</option>
                {lines.map((l) => <option key={l} value={l}>Línea {l}</option>)}
              </select>
            ) : <span>Total planta</span>}
          </div>
          <div className={d.segments} role="group" aria-label="Medida">
            <button type="button" aria-pressed={metric === "minutes"} onClick={() => setMetric("minutes")}>Minutos</button>
            <button type="button" aria-pressed={metric === "count"} onClick={() => setMetric("count")}>Paros</button>
          </div>
        </div>
        <div ref={plot} className={a.plot}>
          {!rows.length && <p>{loading ? "Cargando…" : group ? "Sin paros no planificados con causa en este periodo." : "No se han podido cargar los paros."}</p>}
          {rows.length > 0 && width > 0 && (
            <>
              <svg width={width} height={HEIGHT + 2} aria-hidden="true">
                <defs><linearGradient id="pareto" x2="0" y2="1"><stop stopColor="#ff7a85" /><stop offset="1" stopColor="#e0364d" /></linearGradient></defs>
                {[0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => (
                  <g key={v} data-goal={v === 0.8}>
                    <path d={`M${LEFT} ${y(v)}H${width - RIGHT}`} />
                    <text x={LEFT - 10} y={y(v) + 5} textAnchor="end">{whole(v * top)}</text>
                    <text x={width - RIGHT + 10} y={y(v) + 5}>{Math.round(v * 100)} %</text>
                  </g>
                ))}
                {bars.map((r, i) => {
                  const h = Math.max(2, (HEIGHT - TOP) * (r[metric] / top));
                  const round = Math.min(12, h, bar / 2);
                  return (
                    <path
                      key={r.name} data-bar data-pick={!type} opacity={r.beyond ? 0.4 : 1} onClick={() => open(r.name)}
                      d={`M${x(i) - bar / 2} ${HEIGHT}v${round - h}q0 ${-round} ${round} ${-round}h${bar - 2 * round}q${round} 0 ${round} ${round}V${HEIGHT}z`}
                    />
                  );
                })}
                <polyline points={bars.map((r, i) => `${x(i)},${y(r.acc / 100)}`).join(" ")} />
                {bars.map((r, i) => <circle key={r.name} cx={x(i)} cy={y(r.acc / 100)} r="5" />)}
              </svg>
              <div className={a.labels} style={{ padding: `0 ${RIGHT}px 0 ${LEFT}px`, gridTemplateColumns: `repeat(${bars.length}, 1fr)` }} aria-hidden="true">
                {bars.map((r) => <span key={r.name} title={r.name}>{r.name}</span>)}
              </div>
            </>
          )}
        </div>
        {rows.length > 0 && (
          <table>
            <thead><tr><th>{type ? "Causa" : "Tipo"}</th><th>Minutos</th><th>Paros</th><th>Parte</th><th>Acumulado</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} data-beyond={r.beyond}>
                  <td>{type ? <b>{r.name}</b> : <button type="button" onClick={() => open(r.name)}>{r.name}<Chevron /></button>}</td>
                  <td>{whole(r.minutes)}</td>
                  <td>{r.count}</td>
                  <td>{pct(r.pct / 100)} %</td>
                  <td>{pct(r.acc / 100)} %</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </dialog>
  );
}
