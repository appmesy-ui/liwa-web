const nf = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0, useGrouping: "always" } as Intl.NumberFormatOptions);

export const whole = (n: number) => (n > 0 && n < 1 ? "<1" : nf.format(n));
export const stops = (n: number) => `${nf.format(n)}\u00a0${n === 1 ? "paro" : "paros"}`;

/** "29 dic, 16:00" en la hora de la planta */
export function moment(value: string | number, zone?: string | null) {
  return `${day(value, zone)}, ${clock(value, zone)}`;
}

export const clock = (value: string | number, zone?: string | null) =>
  new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone || undefined }).format(new Date(value));

export const day = (value: string | number, zone?: string | null) =>
  new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: zone || undefined }).format(new Date(value));
