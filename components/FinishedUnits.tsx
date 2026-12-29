import Link from "next/link";

export type FinishedRow = {
  line_code: string | null;
  output_machine?: string | null;
  units_finished?: number | null;
  units_finished_shift?: number | null;
};

export const nf = new Intl.NumberFormat("es-ES", { useGrouping: "always" } as Intl.NumberFormatOptions);

export const total = (rows: FinishedRow[], field: "units_finished" | "units_finished_shift") => {
  const known = rows.filter((r) => r[field] != null);
  return known.length ? known.reduce((sum, r) => sum + Number(r[field]), 0) : null;
};

/** Unidades terminadas: lo que sale de la última máquina de cada línea. */
export default function FinishedUnits({ rows, rangeLabel }: { rows: FinishedRow[]; rangeLabel?: string }) {
  if (!rows.length) return null;
  const known = rows.filter((r) => r.output_machine);
  const missing = rows.filter((r) => !r.output_machine);
  const shift = total(rows, "units_finished_shift");
  const range = total(rows, "units_finished");

  return (
    <section
      aria-label="Unidades terminadas"
      className="flex flex-wrap items-center gap-x-10 gap-y-4 rounded-2xl border border-cyan-300/15 bg-slate-900/70 px-5 py-4 text-slate-100"
    >
      <div className="min-w-[200px] flex-1">
        <h2 className="font-semibold">Unidades terminadas</h2>
        <p className="text-xs text-slate-400">
          {known.length > 0 && (
            <>Buenas que salen de la última máquina: {known.map((r) => `${r.line_code} · ${r.output_machine}`).join(", ")}. </>
          )}
          {missing.length > 0 && (
            <Link href="/settings?tab=machines" className="text-amber-300 underline underline-offset-2">
              Indica la última máquina de {missing.map((r) => r.line_code).join(", ")}
            </Link>
          )}
        </p>
      </div>
      <div>
        <div className="text-xs text-slate-400">Turno actual</div>
        <div className="text-3xl font-semibold tabular-nums">{shift == null ? "—" : nf.format(shift)}</div>
      </div>
      {rangeLabel && (
        <div>
          <div className="text-xs text-slate-400">{rangeLabel}</div>
          <div className="text-3xl font-semibold tabular-nums text-slate-300">{range == null ? "—" : nf.format(range)}</div>
        </div>
      )}
    </section>
  );
}
