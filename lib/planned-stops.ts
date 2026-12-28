import { addCalendarDays, parseCalendarDate, plantCalendarDate } from "./plant-time.ts";

/** Motivo que el cálculo del OEE reconoce como tiempo planificado. */
export const PLANNED_PRODUCTION = "Producción planificada";

/** Marca de las ventanas que crea la pantalla de paros programados. */
export const stopTag = (shiftId: string) => `turno:${shiftId}`;

export type Span = { start: number; end: number };

/** Une los tramos que se tocan o se pisan. */
export function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/** Lo que queda del turno al quitar los paros: su tiempo de producción. */
export function productionSpans(shift: Span, stops: Span[]): Span[] {
  const out: Span[] = [];
  let cursor = shift.start;
  for (const s of mergeSpans(stops)) {
    if (s.start > cursor) out.push({ start: cursor, end: Math.min(s.start, shift.end) });
    cursor = Math.max(cursor, s.end);
  }
  if (cursor < shift.end) out.push({ start: cursor, end: shift.end });
  return out;
}

/**
 * Segundos planificados de [from, to): dentro de las ventanas de producción (sin
 * ventanas, el tramo entero) y fuera de los paros planificados. Un rato que falta
 * en las ventanas y además es un paro solo se quita una vez.
 */
export function plannedSeconds(from: number, to: number, windows: Span[], stops: Span[] = []): number {
  if (to <= from) return 0;
  const planned = windows.length ? mergeSpans(windows) : [{ start: from, end: to }];
  let ms = 0;
  for (const w of planned) {
    const span = { start: Math.max(from, w.start), end: Math.min(to, w.end) };
    if (span.end <= span.start) continue;
    const inside = stops.filter((s) => s.start < span.end && s.end > span.start);
    for (const p of productionSpans(span, inside)) ms += p.end - p.start;
  }
  return Math.floor(ms / 1000);
}

/** Parte de un tramo del turno que cuenta como planificada, según el cálculo del turno. */
export function plannedShare(overlapSec: number, shiftSec: number, plannedSec: number | null | undefined): number {
  if (plannedSec == null || shiftSec <= 0) return overlapSec;
  return overlapSec * Math.min(1, Math.max(0, Number(plannedSec)) / shiftSec);
}

function wallClock(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, calendar: "iso8601", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(ms);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.000Z`);
}

function wallToInstant(day: string, hhmm: string, zone: string): number | null {
  const wall = Date.parse(`${parseCalendarDate(day)}T${hhmm}:00.000Z`);
  let guess = wall;
  for (let i = 0; i < 3; i++) guess += wall - wallClock(guess, zone);
  return wallClock(guess, zone) === wall ? guess : null;
}

/** Tramo del paro en ese turno, en hora de planta. Null si no cabe entero. */
export function stopInShift(shift: Span, from: string, to: string, zone: string): Span | null {
  const firstDay = plantCalendarDate(shift.start, zone);
  for (const day of [firstDay, addCalendarDays(firstDay, 1)]) {
    const start = wallToInstant(day, from, zone);
    const end = wallToInstant(to <= from ? addCalendarDays(day, 1) : day, to, zone);
    if (start !== null && end !== null && start < end && start >= shift.start && end <= shift.end) {
      return { start, end };
    }
  }
  return null;
}
