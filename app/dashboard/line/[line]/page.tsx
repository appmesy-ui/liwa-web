// app/dashboard/line/[line]/page.tsx
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import OeeRing from "@/components/OeeRing";
import { KpiRow, clamp01, level, lineCode, pct } from "@/lib/dashboard";
import type { ProductionDetail } from "@/lib/production-detail";
import type { Lane } from "@/lib/stop-timeline";
import DetailScreen from "../../_detail/DetailScreen";
import Timeline from "../../_detail/Timeline";
import { Chevron } from "../../_detail/parts";
import { PaceChart, ScrapChart, scrapStep, sharedNominal } from "../../_detail/production";
import { useJson, usePeriod } from "../../_detail/useDetail";
import a from "../../_detail/detail.module.css";

const METRICS = [["availability", "Disponibilidad", "Disp."], ["performance", "Rendimiento", "Rend."], ["quality", "Calidad", "Cal."]] as const;
type Stops = { from: string; to: string; timezone: string | null; lanes: Lane[] };

/** Todo lo de una línea en una pantalla: sus indicadores, qué pasó en el tiempo y cada máquina. */
export default function LinePage() {
  const params = useParams<{ line: string }>();
  const code = decodeURIComponent(params.line).toUpperCase();
  const { period, choose } = usePeriod();
  const query = period && new URLSearchParams({ ...period });
  const kpis = useJson<{ rows?: KpiRow[] }>(query && `/api/kpis?${query}&step=all`);
  const stops = useJson<Stops>(query && `/api/stop-breakdown?${query}&line=${encodeURIComponent(code)}`);
  const production = useJson<ProductionDetail>(query && `/api/production-detail?${query}&line=${encodeURIComponent(code)}`);

  const row = kpis.data?.rows?.find((r) => lineCode(r) === code);
  const detail = production.data;
  const name = detail?.lines[0]?.name;
  const nominal = detail && sharedNominal(detail.machines);
  const failed = kpis.failed || stops.failed || production.failed;

  return (
    <DetailScreen
      title={`Línea ${code}`} note={name && name.toUpperCase() !== code ? name : null}
      period={period} choose={choose} loading={kpis.loading || stops.loading || production.loading}
    >
      <section className={a.figures}>
        <OeeRing value={row?.oee ?? null} />
        {METRICS.map(([key, title]) => {
          const value = row?.[key] ?? null;
          const { label, tone } = level(value);
          return (
            <Link key={key} href={`/dashboard/${key}${query ? `?${query}` : ""}`} data-tone={value == null ? undefined : tone}>
              <h2>{title}<Chevron /></h2>
              <strong>{value == null ? "—" : <>{pct(value)}<em>%</em></>}</strong>
              <span className={a.bar}>{value != null && <i style={{ width: `${clamp01(value) * 100}%` }} />}</span>
              <p>{value == null ? (kpis.data ? "Sin datos" : "\u00a0") : label}</p>
            </Link>
          );
        })}
      </section>

      {failed && <div role="alert" className={a.notice}>No se han podido cargar todos los datos de la línea.</div>}

      {stops.data && (
        <Timeline lanes={stops.data.lanes} from={stops.data.from} to={stops.data.to} zone={stops.data.timezone}>
          {detail && (
            <>
              <span className={a.track}>Ritmo<small>{nominal ? `nominal ${Math.round(nominal)}` : "del nominal"}</small></span>
              <PaceChart detail={detail} />
              <span className={a.track}>Rechazos<small>{scrapStep(detail).label}</small></span>
              <ScrapChart detail={detail} />
            </>
          )}
        </Timeline>
      )}

      {detail && detail.machines.length > 0 && (
        <section className={`${a.panel} ${a.machines}`}>
          <h3>Máquinas</h3>
          <table>
            <thead>
              <tr>
                <th>Máquina</th>
                {METRICS.map(([key, title, short]) => <th key={key}><abbr data-short={short}>{title}</abbr></th>)}
                <th>OEE</th>
              </tr>
            </thead>
            <tbody>
              {detail.machines.map((m) => {
                const parts = METRICS.map(([key]) => m[key]);
                const oee = parts.some((v) => v == null) ? null : parts.reduce<number>((x, v) => x * v!, 1);
                return (
                  <tr key={m.id}>
                    <td title={m.name}><b>{m.name}</b><abbr>{m.code}</abbr></td>
                    {[...parts, oee].map((v, i) => <td key={i}>{v == null ? "—" : <>{pct(v)}<em> %</em></>}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </DetailScreen>
  );
}
