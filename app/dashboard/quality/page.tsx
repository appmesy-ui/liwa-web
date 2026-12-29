// app/dashboard/quality/page.tsx
"use client";

import { useMemo } from "react";
import { nf } from "@/lib/dashboard";
import { ProductionDetail, scrapOf, unitsOf } from "@/lib/production-detail";
import DetailScreen from "../_detail/DetailScreen";
import { LineList, Summary } from "../_detail/parts";
import { ChartAxis, ScrapChart, ShiftList, machineLabel, manyLines, scrapSeries } from "../_detail/production";
import { useJson, usePeriod } from "../_detail/useDetail";
import { useLines } from "../_detail/useLines";
import a from "../_detail/detail.module.css";

const share = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function QualityPage() {
  const { period, choose } = usePeriod();
  const kpis = useLines("quality", period);
  const { data, failed, loading } = useJson<ProductionDetail>(period && `/api/production-detail?${new URLSearchParams({ ...period })}`);
  const { series, machines, total } = useMemo(() => {
    const series = data ? scrapSeries(data) : [];
    const color = new Map(series.flatMap((x) => x.machines.map((m) => [m.id, x.color] as const)));
    const machines = (data?.machines ?? [])
      .map((m) => ({ id: m.id, name: machineLabel(m, !!data && manyLines(data)), scrap: scrapOf(m), units: unitsOf(m), color: color.get(m.id) }))
      .sort((x, y) => y.scrap - x.scrap);
    return { series, machines, total: machines.reduce((sum, m) => sum + m.scrap, 0) };
  }, [data]);

  return (
    <DetailScreen title="Calidad" note={kpis.note} period={period} choose={choose} loading={kpis.loading || loading}>
      <Summary {...kpis} error="No se ha podido cargar la calidad." good="Buenas" lost="Rechazo" />
      {failed && <div role="alert" className={a.notice}>No se han podido cargar los rechazos.</div>}
      {data && (
        <section className={a.panel}>
          <div className={a.head}>
            <h3>Rechazos<em>{nf.format(total)} u</em></h3>
            <div className={a.legend}>{series.map((x) => <span key={x.name} style={{ "--kind": x.color } as React.CSSProperties}>{x.name}</span>)}</div>
          </div>
          <ScrapChart detail={data} ticks />
          <ChartAxis detail={data} />
        </section>
      )}
      <div className={a.pair}>
        {data && (
          <section className={a.panel}>
            <h3>Máquinas</h3>
            {machines.map((m) => (
              <div key={m.id} className={a.line}>
                <span className={a.lineName}>{m.name}</span>
                <span className={a.bar}>{m.scrap > 0 && <i style={{ width: `${(m.scrap / total) * 100}%`, background: m.color }} />}</span>
                <small>{nf.format(m.scrap)} u</small>
                <span className={a.lineValue}>{m.units ? `${share.format((m.scrap / m.units) * 100)} %` : "—"}</span>
              </div>
            ))}
          </section>
        )}
        <div>
          {data && <ShiftList detail={data} field="quality" />}
          {kpis.lines.length > 0 && period && <LineList lines={kpis.lines} metric="quality" period={period} />}
        </div>
      </div>
    </DetailScreen>
  );
}
