/** Días del calendario, AAAA-MM-DD. Vacío es sin límite. */
export type Days = { from: string; to: string };

const text = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-ES", { ...options, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const short = (iso: string) => text(iso, { day: "numeric", month: "short" });

/** "22 a 29 dic", "28 nov a 3 dic", "29 dic" */
export function daysLabel({ from, to }: Days): string {
  if (!from && !to) return "Todas las fechas";
  if (!to) return `Desde el ${short(from)}`;
  if (!from) return `Hasta el ${short(to)}`;
  if (from === to) return short(from);
  return `${from.slice(0, 7) === to.slice(0, 7) ? text(from, { day: "numeric" }) : short(from)} a ${short(to)}`;
}
