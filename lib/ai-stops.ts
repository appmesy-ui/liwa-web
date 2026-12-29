import type { StopBreakdown, StopGroup } from "./stop-breakdown.ts";

const share = (part: number, total: number) =>
  `${total > 0 ? Math.round((part / total) * 1000) / 10 : 0}%`;

function group(g: StopGroup, top: number) {
  const causes = g.types.flatMap((t) =>
    t.causes.map((c) => ({ causa: c.name, tipo: t.name, minutos: Math.round(c.minutes), paros: c.count, pct: share(c.minutes, g.minutes), ms: c.minutes }))
  ).sort((a, b) => b.ms - a.ms);
  return {
    minutos: Math.round(g.minutes),
    paros: g.count,
    tipos: g.types.map((t) => ({
      tipo: t.name, minutos: Math.round(t.minutes), paros: t.count, pct: share(t.minutes, g.minutes),
    })),
    causas: causes.slice(0, top).map(({ ms, ...c }) => c),
    ...(causes.length > top ? { causas_no_mostradas: causes.length - top } : {}),
  };
}

/** El reparto de paros para la IA: cada % es sobre su propio grupo, nunca sobre la suma de los dos. */
export function stopsForAi(b: StopBreakdown, top = 10) {
  return {
    nota: "minutos sumados de todas las máquinas; cada pct es sobre los minutos de su grupo (no planificados o planificados)",
    no_planificados: { descuenta_del_oee: true, ...group(b.unplanned, top) },
    planificados: { descuenta_del_oee: false, ...group(b.planned, top) },
  };
}
