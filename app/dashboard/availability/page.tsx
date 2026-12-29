// app/dashboard/availability/page.tsx
"use client";

import { useMemo, useState } from "react";
import { lineCode } from "@/lib/dashboard";
import type { StopBreakdown } from "@/lib/stop-breakdown";
import type { Lane } from "@/lib/stop-timeline";
import DetailScreen from "../_detail/DetailScreen";
import Timeline from "../_detail/Timeline";
import { LineList, Summary } from "../_detail/parts";
import { useJson, usePeriod } from "../_detail/useDetail";
import { useLines } from "../_detail/useLines";
import Pareto from "./Pareto";
import StopGroupCard from "./StopGroups";
import StopList from "./StopList";
import s from "../dashboard.module.css";
import a from "../_detail/detail.module.css";

type Stops = StopBreakdown & { from: string; to: string; timezone: string | null; lanes: Lane[] };

export default function AvailabilityPage() {
  const { period, choose } = usePeriod();
  const kpis = useLines("availability", period);
  const { data: stops, failed, loading } = useJson<Stops>(period && `/api/stop-breakdown?${new URLSearchParams({ ...period })}`);
  const [showPareto, setShowPareto] = useState(false);
  const names = useMemo(() => new Map((stops?.lanes ?? []).map((l) => [l.id, l.name])), [stops]);

  return (
    <DetailScreen
      title="Disponibilidad" note={kpis.note} period={period} choose={choose} loading={kpis.loading || loading}
      actions={<button type="button" className={s.link} disabled={!stops} onClick={() => setShowPareto(true)}>Pareto</button>}
    >
      <Summary {...kpis} error="No se ha podido cargar la disponibilidad." good="Disponible" lost="Pérdida" />
      {failed && <div role="alert" className={a.notice}>No se han podido cargar los paros por tipo ni la cronología.</div>}
      {stops && <Timeline lanes={stops.lanes} from={stops.from} to={stops.to} zone={stops.timezone} />}
      <div className={a.pair}>
        <StopGroupCard title="No planificados" hint="Descuentan del OEE" tone="unplanned" group={stops?.unplanned} />
        <div>
          <StopGroupCard title="Planificados" hint="No descuentan del OEE" tone="planned" group={stops?.planned} />
          {kpis.lines.length > 0 && period && <LineList lines={kpis.lines} metric="availability" period={period} />}
        </div>
      </div>
      {period && <StopList period={period} names={names} />}
      {showPareto && period && <Pareto period={period} lines={kpis.lines.map(lineCode).sort()} all={stops?.unplanned} onClose={() => setShowPareto(false)} />}
    </DetailScreen>
  );
}
