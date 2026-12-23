/** Calendario civil de planta. Los instantes almacenados y los CSV siguen en UTC. */
const DAY_MS = 86_400_000;

export function parseCalendarDate(value: string | null, label = "fecha"): string {
  const day = value?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Error(`${label}: usa YYYY-MM-DD.`);
  }
  const instant = new Date(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== day) {
    throw new Error(`${label}: fecha de calendario inválida.`);
  }
  return day;
}

// Las fechas civiles son valores del calendario, no medianoches del navegador.
export function addCalendarDays(day: string, count: number): string {
  const parsed = parseCalendarDate(day);
  return new Date(Date.parse(`${parsed}T00:00:00.000Z`) + count * DAY_MS)
    .toISOString().slice(0, 10);
}

export function calendarDays(from: string, to: string, maxDays = 366): string[] {
  const start = parseCalendarDate(from, "Desde");
  const end = parseCalendarDate(to, "Hasta");
  const count = (Date.parse(end) - Date.parse(start)) / DAY_MS + 1;
  if (count < 1) throw new Error("Hasta debe ser igual o posterior a Desde.");
  if (count > maxDays) throw new Error(`El calendario permite hasta ${maxDays} días por consulta.`);
  return Array.from({ length: count }, (_, i) => addCalendarDays(start, i));
}

export function requirePlantTimezone(zone?: string | null): string {
  if (!zone?.trim()) throw new Error("Configura la zona horaria IANA de la planta antes de consultar fechas o crear turnos.");
  try {
    new Intl.DateTimeFormat("es-ES", { timeZone: zone }).format(0);
  } catch {
    throw new Error("Zona horaria de planta inválida. Usa un nombre IANA, por ejemplo Europe/Madrid o America/Panama.");
  }
  return zone;
}

function dateFormatter(zone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, calendar: "iso8601", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
}

function dateOf(ms: number, formatter: Intl.DateTimeFormat): string {
  const parts = formatter.formatToParts(ms);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("year").padStart(4, "0")}-${pick("month")}-${pick("day")}`;
}

export function plantCalendarDate(value: string | number | Date, zone: string): string {
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return dateOf(ms, dateFormatter(requirePlantTimezone(zone)));
}

// Localiza el primer instante del día civil, sin presuponer un día de 24 horas.
// El recorrido por horas evita depender del signo del offset; la búsqueda dentro
// del tramo conserva milisegundos. Una fecha civil omitida se rechaza.
function localDayStart(day: string, zone: string): number {
  const center = Date.parse(`${parseCalendarDate(day)}T00:00:00.000Z`);
  const formatter = dateFormatter(zone);
  const step = 3_600_000;
  let previous = center - 48 * step;
  for (let cursor = previous + step; cursor <= center + 48 * step; cursor += step) {
    if (dateOf(cursor, formatter) === day) {
      let lo = previous;
      let hi = cursor;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (dateOf(mid, formatter) === day) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    previous = cursor;
  }
  throw new Error(`La fecha ${day} no existe en la zona ${zone}.`);
}

/** Desde y Hasta inclusive en el calendario de planta; resultado UTC [inicio, fin). */
export function plantDayRange(from: string, to: string, timezone: string) {
  const start = parseCalendarDate(from, "Desde");
  const end = parseCalendarDate(to, "Hasta");
  if (end < start) throw new Error("Hasta debe ser igual o posterior a Desde.");
  const zone = requirePlantTimezone(timezone);
  const startMs = localDayStart(start, zone);
  // Comprueba también que el último día solicitado exista.
  localDayStart(end, zone);
  const endMs = localDayStart(addCalendarDays(end, 1), zone);
  return {
    fromIso: new Date(startMs).toISOString(),
    toExclusiveIso: new Date(endMs).toISOString(),
  };
}

export function formatPlantDateTime(value?: string | null, zone?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: zone || "UTC", year: "2-digit", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset",
  }).format(date);
}

export function formatPlantClock(value?: string | null, zone?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: zone || "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}

export function formatCalendarDate(value: string): string {
  return new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", dateStyle: "short" })
    .format(new Date(`${parseCalendarDate(value)}T00:00:00Z`));
}
