import { addCalendarDays, calendarDays, parseCalendarDate } from "./plant-time.ts";

export type ShiftWithLines = {
  shift_instance_id: string;
  shift_instance_lines?: { line_id: string }[] | null;
};

const linesOf = (s: { shift_instance_lines?: { line_id: string }[] | null }) =>
  (s.shift_instance_lines ?? []).map((l) => l.line_id);

/** Un turno sin líneas es de toda la planta. Primero el turno propio de la línea. */
export function pickShift<T extends ShiftWithLines>(shifts: T[], lineId: string | null): T | null {
  return (
    shifts.find((s) => lineId !== null && linesOf(s).includes(lineId)) ??
    shifts.find((s) => linesOf(s).length === 0) ??
    null
  );
}

/** Días entre from y until (inclusive) que caen en weekdays (lunes = 1 … domingo = 7). */
export function repeatDates(from: string, until: string, weekdays: number[], maxDays = 184): string[] {
  if (!weekdays.length || weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
    throw new Error("Elige al menos un día de la semana.");
  }
  const days = calendarDays(from, until, 366);
  if (days.length > maxDays) throw new Error("Puedes repetir un turno hasta seis meses.");
  return days.filter((day) =>
    weekdays.includes(((new Date(`${day}T00:00:00.000Z`).getUTCDay() + 6) % 7) + 1)
  );
}

/** Intervalo en la hora del reloj de la planta. Solo sirve para comparar turnos entre sí. */
export type WallInterval = { start: number; end: number; lineIds: string[] };

export function templateInterval(day: string, startsAt: string, endsAt: string, lineIds: string[]): WallInterval {
  const at = (d: string, t: string) => Date.parse(`${parseCalendarDate(d)}T${t.slice(0, 8)}.000Z`);
  return {
    start: at(day, startsAt),
    end: at(endsAt <= startsAt ? addCalendarDays(day, 1) : day, endsAt),
    lineIds,
  };
}

export function instantInterval(startsAt: string, endsAt: string, zone: string, lineIds: string[]): WallInterval {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, calendar: "iso8601", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const wall = (iso: string) => {
    const p = Object.fromEntries(format.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.000Z`);
  };
  return { start: wall(startsAt), end: wall(endsAt), lineIds };
}

/** Se pisan si coinciden en el tiempo y en alguna línea (sin líneas = toda la planta). */
export function overlaps(a: WallInterval, b: WallInterval): boolean {
  if (a.start >= b.end || b.start >= a.end) return false;
  return !a.lineIds.length || !b.lineIds.length || a.lineIds.some((id) => b.lineIds.includes(id));
}

/** Mensajes de la base sobre turnos, en palabras del usuario. */
export function shiftErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (error?.code === "23505") return "Ese turno ya existe ese día.";
  if (message.includes("No modificar un turno iniciado")) return "Este turno ya ha empezado o tiene datos: no se puede cambiar.";
  if (message.includes("Hora local")) return "Ese día cambia la hora oficial y el horario del turno no es válido.";
  if (message.includes("Plantilla no pertenece")) return "Ese tipo de turno es de otra planta.";
  return message || "Error interno";
}
