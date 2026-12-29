// app/dashboard/performance/page.tsx
"use client";

import { nf } from "@/lib/dashboard";
import type { ProductionDetail } from "@/lib/production-detail";
import DetailScreen from "../_detail/DetailScreen";
import { LevelRow, LineList, Summary } from "../_detail/parts";
import { ChartAxis, PaceChart, ShiftList, machineLabel, manyLines, sharedNominal } from "../_detail/production";
import { useJson, usePeriod } from "../_detail/useDetail";
import { useLines } from "../_detail/useLines";
import a from "../_detail/detail.module.css";

export default function PerformancePage() {
  const { period, choose } = usePeriod();
  const kpis = useLines("performance", period);
  const { data, failed, loading } = useJson<ProductionDetail>(period && `/api/production-detail?${new URLSearchParams({ ...period })}`);
  const many = !!data && manyLines(data);

  return (
    <DetailScreen title="Rendimiento" note={kpis.note} period={period} choose={choose} loading={kpis.loading || loading}>
      <Summary {...kpis} error="No se ha podido cargar el rendimiento." good="A velocidad nominal" lost="Pérdida de velocidad" />
      {failed && <div role="alert" className={a.notice}>No se han podido cargar el ritmo ni las máquinas.</div>}
      {data && (
        <section className={a.panel}>
          <div className={a.head}>
            <h3>Ritmo en marcha</h3>
            <div className={a.legend}>
              <span className={a.real}>Real</span><span className={a.pending}>Nominal</span>
              <span className={a.plain}>{sharedNominal(data.machines) ? "u/min" : "% del nominal"}</span>
            </div>
          </div>
          <PaceChart detail={data} ticks />
          <ChartAxis detail={data} />
        </section>
      )}
      <div className={a.pair}>
        {data && (
          <section className={a.panel}>
            <h3>Máquinas</h3>
            {data.machines.map((m) => (
              <LevelRow
                key={m.id} name={machineLabel(m, many)} value={m.performance}
                note={m.nominal && m.performance != null ? `${nf.format(Math.round(m.nominal * m.performance))} u/min` : null}
              />
            ))}
          </section>
        )}
        <div>
          {data && <ShiftList detail={data} field="performance" />}
          {kpis.lines.length > 0 && period && <LineList lines={kpis.lines} metric="performance" period={period} />}
        </div>
      </div>
    </DetailScreen>
  );
}
