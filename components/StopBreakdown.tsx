"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { NO_CAUSE } from "@/lib/stop-breakdown";
import type { StopBreakdown as Data, StopGroup, StopType } from "@/lib/stop-breakdown";

const nf = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0, useGrouping: "always" } as Intl.NumberFormatOptions);
const minutes = (n: number) => `${n > 0 && n < 1 ? "<1" : nf.format(n)}\u00a0min`;
const percent = (n: number) => `${n > 0 && n < 1 ? "<1" : nf.format(n)}\u00a0%`;
const SHOWN = 6;
const stops = (n: number) => `${nf.format(n)} ${n === 1 ? "paro" : "paros"}`;

/** En qué se va el tiempo parado: por tipo y, dentro de cada tipo, por causa. */
export default function StopBreakdown({ from, to }: { from?: string | null; to?: string | null }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setData(null);
      setError(null);
      try {
        const q = new URLSearchParams();
        if (from) q.set("from", from);
        if (to) q.set("to", to);
        const res = await fetch(`/api/stop-breakdown?${q}`, { cache: "no-store" });
        const json = await res.json();
        if (!json?.ok) throw new Error(json?.error);
        if (alive) setData(json);
      } catch (e: any) {
        if (alive) setError(e?.message || "No se ha podido leer el reparto de paros.");
      }
    })();
    return () => { alive = false; };
  }, [from, to]);

  return (
    <section aria-label="Paros por tipo" className="mb-6">
      <div className="mb-3">
        <h2 className="text-lg font-semibold tracking-tight text-slate-100">Paros por tipo</h2>
        <p className="text-xs text-slate-400">
          Minutos sumados de todas las máquinas en el rango. Pulsa un tipo para ver sus causas.
        </p>
      </div>
      {error && (
        <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">{error}</div>
      )}
      {!error && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Group title="No planificados" hint="Descuentan del OEE" bar="bg-rose-400" group={data?.unplanned} />
          <Group title="Planificados" hint="No descuentan del OEE" bar="bg-sky-400" group={data?.planned} />
        </div>
      )}
    </section>
  );
}

function Group({ title, hint, bar, group }: { title: string; hint: string; bar: string; group?: StopGroup }) {
  const top = group?.types.find((t) => !t.unclassified);
  const cause = top?.causes[0];
  const pending = group?.types.find((t) => t.unclassified);
  return (
    <div className="liwa-panel p-4 md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-100">{title}</h3>
          <p className="text-xs text-slate-400">{hint}</p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-semibold tabular-nums text-white">{group ? minutes(group.minutes) : "…"}</div>
          <div className="text-xs text-slate-400">{group ? stops(group.count) : ""}</div>
        </div>
      </div>

      {group && !group.types.length && <p className="mt-4 text-sm text-slate-400">Sin paros en este rango.</p>}
      {top && (
        <p className="mt-4 text-sm text-slate-200">
          Lo que más pesa: <b>{top.name}</b> ({percent(top.pct)})
          {cause && cause.name !== top.name && cause.name !== NO_CAUSE && <>, sobre todo <b>{cause.name}</b></>}.
        </p>
      )}
      <div className="mt-3 grid gap-1">
        {group?.types.map((t) => <TypeRow key={t.name} type={t} bar={bar} />)}
      </div>
      {pending && (
        <p className="mt-3 text-xs text-amber-200">
          {percent(pending.pct)} del tiempo no tiene causa todavía.{" "}
          <Link href="/pending" className="underline underline-offset-2">Clasificar paros</Link>
        </p>
      )}
    </div>
  );
}

function TypeRow({ type, bar }: { type: StopType; bar: string }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  // Si sobra una sola causa, se enseña en vez de esconderla.
  const shown = all || type.causes.length <= SHOWN + 1 ? type.causes : type.causes.slice(0, SHOWN);
  const detail = !type.unclassified && !(type.causes.length === 1 && type.causes[0].name === type.name);
  const body = (
    <>
      <span className="flex items-baseline gap-2">
        <ChevronRight aria-hidden className={`h-4 w-4 shrink-0 self-center transition-transform ${detail ? "" : "invisible"} ${open ? "rotate-90" : ""}`} />
        <span className={`min-w-0 flex-1 ${type.unclassified ? "text-slate-400" : "text-slate-100"}`}>{type.name}</span>
        <span className="text-xs tabular-nums text-slate-400">{minutes(type.minutes)} · {stops(type.count)}</span>
        <span className="w-12 text-right font-semibold tabular-nums text-slate-100">{percent(type.pct)}</span>
      </span>
      <span className="ml-6 mt-1.5 block h-2 overflow-hidden rounded-full bg-slate-800">
        <span className={`block h-full rounded-full ${type.unclassified ? "bg-slate-500" : bar}`} style={{ width: `${type.pct}%` }} />
      </span>
    </>
  );
  if (!detail) return <div className="px-2 py-2 text-sm">{body}</div>;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="block w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5">
        {body}
      </button>
      {open && (
        <ul className="mb-2 ml-8 mr-2 grid gap-2 border-l border-white/10 pl-4 pt-1 text-sm">
          {shown.map((c) => (
            <li key={c.name}>
              <span className="flex items-baseline gap-2">
                <span className={`min-w-0 flex-1 ${c.name === NO_CAUSE ? "text-slate-400" : "text-slate-200"}`}>{c.name}</span>
                <span className="text-xs tabular-nums text-slate-400">{minutes(c.minutes)} · {stops(c.count)}</span>
                <span className="w-12 text-right tabular-nums text-slate-200">{percent(c.pct)}</span>
              </span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-800">
                <span className={`block h-full rounded-full opacity-60 ${c.name === NO_CAUSE ? "bg-slate-500" : bar}`} style={{ width: `${c.pct}%` }} />
              </span>
            </li>
          ))}
          {shown.length < type.causes.length && (
            <li>
              <button type="button" onClick={() => setAll(true)} className="text-xs text-cyan-200 underline underline-offset-2">
                Ver {type.causes.length - shown.length} causas más
              </button>
            </li>
          )}
          <li className="text-xs text-slate-500">% sobre el tiempo de {type.name}</li>
        </ul>
      )}
    </div>
  );
}
