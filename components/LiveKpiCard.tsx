"use client";

import { useLiwaTelemetry } from "@/lib/use-liwa-telemetry";

export default function LiveKpiCard({
  orgPlantFilter, // ej: "tecno/demo"
  machineId,      // ej: "M1"
  title = "Producción en vivo",
}: {
  orgPlantFilter?: string;
  machineId?: string;
  title?: string;
}) {
  const { status, lastByMachine } = useLiwaTelemetry();

  const candidates = Object.values(lastByMachine).filter((r) => {
    const okOrgPlant = orgPlantFilter
      ? `${r.org}/${r.plant}` === orgPlantFilter
      : true;
    const okMachine = machineId ? r.machine === machineId : true;
    return okOrgPlant && okMachine;
  });

  const row =
    candidates.find((r) => r.status === "RUN") ??
    candidates[0] ??
    undefined;


  const connection = status === "connected" ? "MQTT conectado" : status === "connecting" ? "Conectando…" : status === "error" ? "Error MQTT" : "MQTT sin conexión";
  return (
    <div className="ui-panel ui-pad flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-semibold text-base">{title}</h3>
        <span className={"ui-badge " + (status === "connected" ? "ui-positive" : status === "error" ? "ui-danger" : "ui-muted")}>
          <span className="ui-badge-dot" />{connection}
        </span>
      </div>
      {row ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="ui-muted text-xs">{row.org} / {row.plant}</div>
            <span className="ui-badge">Último estado: {row.status === "RUN" ? "En marcha" : row.status === "STOP" ? "Parada" : row.status || "—"}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="col-span-2"><div className="ui-muted text-xs">Velocidad</div><div className="text-2xl font-semibold tabular-nums">{numOrDash(row.speed_u_min)} <span className="text-xs font-normal ui-muted">u/min</span></div></div>
            <div><div className="ui-muted text-xs">Producidas</div><div className="font-semibold tabular-nums">{numOrDash(row.out_count)}</div></div>
            <div><div className="ui-muted text-xs">Rechazadas</div><div className="font-semibold tabular-nums">{numOrDash(row.scrap_count)}</div></div>
          </div>
          <p className="ui-muted text-xs">Último mensaje: {fmtTs(row.ts)} (hora local)</p>
        </>
      ) : <div className="ui-muted text-sm py-4">Sin mensajes recibidos.</div>}
    </div>
  );
}

function numOrDash(n?: number) {
  return typeof n === "number" && Number.isFinite(n) ? new Intl.NumberFormat("es-ES").format(n) : "—";
}
function fmtTs(ts: string) {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString("es-ES");
}
