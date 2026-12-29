// app/dashboard/page.tsx
"use client";

import { Hanken_Grotesk } from "next/font/google";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import TopNav from "@/components/TopNav";
import { nf, total } from "@/components/FinishedUnits";
import { KpiRow, clamp01, headline, level, lineCode, pct, totals, trend } from "@/lib/dashboard";
import s from "./dashboard.module.css";

const font = Hanken_Grotesk({ subsets: ["latin"], display: "swap" });

const RANGES = {
  "24h": { days: 1, label: "24 h", long: "Últimas 24 horas", units: "Turnos de las últimas 24 h" },
  "7d": { days: 7, label: "7 días", long: "Últimos 7 días", units: "Turnos de 7 días" },
  "30d": { days: 30, label: "30 días", long: "Últimos 30 días", units: "Turnos de 30 días" },
} as const;
type Range = keyof typeof RANGES;

const METRICS = [
  ["availability", "Disponibilidad"],
  ["performance", "Rendimiento"],
  ["quality", "Calidad"],
] as const;

const dateTime = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Ring({ value, label, title }: { value: number | null; label: string; title?: string }) {
  return (
    <div className={s.ring} style={{ "--v": value ?? 0 } as CSSProperties} data-empty={!value} role="img" aria-label={value == null ? "OEE sin datos" : `OEE ${pct(value)} %`}>
      <i className={s.track} />
      <i className={s.start} />
      <i className={s.arc} />
      <i className={s.tip} />
      <div className={s.center}>
        <span>OEE</span>
        <b>{value == null ? "—" : <>{pct(value)}<em>%</em></>}</b>
        <small title={title}>{label}</small>
      </div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  const y = (v: number) => (span ? 3 + (1 - (v - min) / span) * 22 : 14);
  const points = values.map((v, i) => [3 + (i / (values.length - 1)) * 84, y(v)]);
  const [x, last] = points[points.length - 1];
  return (
    <svg className={s.spark} viewBox="0 0 90 28" aria-hidden="true">
      <polyline points={points.map((p) => p.join(",")).join(" ")} />
      <circle cx={x} cy={last} r="3" />
    </svg>
  );
}

function Trend({ values }: { values: number[] }) {
  const points = trend(values);
  if (points == null) return <span className={s.flat} title="Hacen falta al menos dos turnos o días completos">—</span>;
  if (points === 0) return <span className={s.flat}>Sin cambios</span>;
  return (
    <span className={points > 0 ? s.up : s.down}>
      {points > 0 ? "+" : "−"}{pct(Math.abs(points) / 100)} puntos
    </span>
  );
}

/** Elegir líneas. Sin ninguna marcada se ven todas. */
function LinePicker({ codes, selected, onChange }: { codes: string[]; selected: string[]; onChange: (next: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!codes.length) return null;
  if (codes.length === 1) return <span className={s.soft}>Línea {codes[0]}</span>;

  const label = !selected.length ? "Todas las líneas" : selected.length > 3 ? `${selected.length} líneas` : selected.join(", ");
  const toggle = (code: string) => {
    const next = selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code].sort();
    onChange(next.length === codes.length ? [] : next);
  };
  const option = (text: string, on: boolean, onClick: () => void) => (
    <button key={text} type="button" role="menuitemcheckbox" aria-checked={on} onClick={onClick}>{text}</button>
  );

  return (
    <div className={s.picker} ref={box}>
      <button type="button" className={s.pick} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1.5 1.5 6 6l4.5-4.5" /></svg>
      </button>
      {open && (
        <div className={s.menu} role="menu" aria-label="Líneas">
          {option("Todas las líneas", !selected.length, () => onChange([]))}
          {codes.map((code) => option(code, selected.includes(code), () => toggle(code)))}
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [range, setRange] = useState<Range>("24h");
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(null);
  const [rows, setRows] = useState<KpiRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [email, setEmail] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string | null>(null);

  // El periodo va también en la dirección, para que la IA lo lea
  useEffect(() => {
    const now = new Date();
    const start = new Date(now);
    start.setDate(now.getDate() - RANGES[range].days);
    const next = { from: start.toISOString(), to: now.toISOString() };
    setPeriod(next);
    router.replace(`/dashboard?${new URLSearchParams(next)}`, { scroll: false });
  }, [range, router]);

  // Usuario y empresa. Sin empresa o sin líneas, a la configuración inicial
  useEffect(() => {
    (async () => {
      const supabase = createClientComponentClient() as any;
      try {
        const { data } = await supabase.auth.getSession();
        const user = data.session?.user;
        setEmail(user?.email ?? null);
        if (user) {
          const { data: members, error: membersError } = await supabase
            .schema("liwa").from("org_members").select("org_id").eq("user_id", user.id).eq("status", "active").limit(1);
          const orgId = members?.[0]?.org_id;
          if (!orgId && !membersError) return window.location.replace("/onboarding");
          if (orgId) {
            const { data: lines, error: linesError } = await supabase
              .schema("liwa").from("lines").select("id").eq("org_id", orgId).limit(1);
            if (!linesError && lines?.length === 0) return window.location.replace("/onboarding");
          }
        }
      } catch {
        // Sin conexión: el aviso sale al pedir los indicadores
      }
      try {
        const me = await (await fetch("/api/me")).json();
        setOrgName(me?.orgs?.[0]?.name ?? null);
      } catch {
        // El nombre de la empresa es solo informativo
      }
    })();
  }, []);

  useEffect(() => {
    if (!period) return;
    const abort = new AbortController();
    const get = async (url: string) => {
      const res = await fetch(url, { cache: "no-store", signal: abort.signal });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error);
      return json;
    };

    setLoading(true);
    setPending(null);
    get(`/api/kpis?${new URLSearchParams({ ...period, step: "all" })}`)
      .then((json) => {
        const next: KpiRow[] = Array.isArray(json.rows) ? json.rows : [];
        setRows(next.sort((a, b) => lineCode(a).localeCompare(lineCode(b))));
        setError(false);
      })
      .catch(() => {
        if (abort.signal.aborted) return;
        setRows([]);
        setError(true);
      })
      .finally(() => !abort.signal.aborted && setLoading(false));
    get(`/api/downtimes?${new URLSearchParams({ ...period, state: "pending", limit: "1" })}`)
      .then((json) => setPending(Number(json.total_count ?? 0)))
      .catch(() => {});
    return () => abort.abort();
  }, [period]);

  const codes = useMemo(() => [...new Set((rows ?? []).filter((r) => r.line_code).map(lineCode))], [rows]);
  const active = selected.filter((code) => codes.includes(code));
  const shown = (rows ?? []).filter((r) => !active.length || active.includes(lineCode(r)));
  const sum = totals(shown);
  const first = rows === null;
  const query = period ? `?${new URLSearchParams(period)}` : "";
  const outputs = shown.filter((r) => r.output_machine);
  const missing = shown.filter((r) => !r.output_machine);
  const units = (field: "units_finished" | "units_finished_shift") => {
    const n = total(shown, field);
    return n == null ? "—" : nf.format(n);
  };

  return (
    <div className={`${font.className} ${s.screen}`} data-full-bleed>
      <TopNav current="/dashboard" email={email} />
      <div className={s.main}>
        <div className={s.top}>
          <div className={s.place}>
            <h1>{orgName ?? "Dashboard"}</h1>
            <LinePicker codes={codes} selected={active} onChange={setSelected} />
          </div>
          <div className={s.actions}>
            <Link href="/dashboard/reporting" className={s.link}>Informes</Link>
            <div className={s.segments} role="group" aria-label="Periodo">
              {(Object.keys(RANGES) as Range[]).map((r) => (
                <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)}>{RANGES[r].label}</button>
              ))}
            </div>
          </div>
        </div>

        <div className={s.content} data-loading={loading} aria-busy={loading}>
          <section className={s.hero}>
            <Ring
              value={sum?.oee ?? null}
              label={RANGES[range].long}
              title={period ? `${dateTime.format(new Date(period.from))} a ${dateTime.format(new Date(period.to))}` : undefined}
            />
            <div>
              <h2 role={error ? "alert" : undefined}>
                {error ? "No se han podido cargar los datos." : first ? "\u00a0" : headline(sum)}
              </h2>
              {METRICS.map(([key, name]) => {
                const value = sum?.[key];
                const { label, tone } = level(value);
                return (
                  <Link key={key} href={`/dashboard/${key}${query}`} className={s.metric} data-empty={value == null} data-tone={value == null ? undefined : tone}>
                    <span className={s.name}>{name}</span>
                    {value != null && <span className={s.level}>{label}</span>}
                    <svg className={s.chevron} viewBox="0 0 8 12" aria-hidden="true"><path d="M1.5 1.5 6 6l-4.5 4.5" /></svg>
                    <span className={s.value}>{value == null ? "—" : <>{pct(value)}<em>%</em></>}</span>
                    <span className={s.bar}><i style={{ width: `${clamp01(value) * 100}%` }} /></span>
                  </Link>
                );
              })}
            </div>
          </section>

          <div className={s.pair}>
            <section className={s.card}>
              <div>
                <h3>Unidades terminadas</h3>
                {outputs.length > 0 && (
                  <p>Buenas que salen de la última máquina: {outputs.map((r) => `${lineCode(r)}\u00a0·\u00a0${r.output_machine}`).join(", ")}</p>
                )}
                {missing.length > 0 && (
                  <Link href="/settings?tab=machines" className={s.link}>Indica la última máquina de {missing.map(lineCode).join(", ")}</Link>
                )}
              </div>
              <dl>
                <div><dd>{units("units_finished_shift")}</dd><dt>Turno actual</dt></div>
                <div><dd>{units("units_finished")}</dd><dt>{RANGES[range].units}</dt></div>
              </dl>
            </section>
            <Link href="/pending" className={s.card}>
              <div>
                <h3>Paros sin clasificar</h3>
                <span className={s.link}>{pending === 0 ? "Ver paros" : "Clasificar"}</span>
              </div>
              <strong data-zero={!pending}>{pending == null ? "—" : nf.format(pending)}</strong>
            </Link>
          </div>

          <section className={s.lines}>
            <h3>Líneas</h3>
            {!shown.length ? (
              <p>{first ? "\u00a0" : "Sin datos"}</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Línea</th>
                    <th><abbr data-short="Disp.">Disponibilidad</abbr></th>
                    <th><abbr data-short="Rend.">Rendimiento</abbr></th>
                    <th>Calidad</th>
                    <th>OEE</th>
                    <th>Tendencia</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const values = (r.spark ?? []).filter((v): v is number => v != null);
                    return (
                      <tr key={lineCode(r)}>
                        <td>{lineCode(r)}</td>
                        {(["availability", "performance", "quality", "oee"] as const).map((key) => (
                          <td key={key} data-low={key !== "oee" && clamp01(r[key]) < 0.75}>
                            {pct(r[key])} %
                          </td>
                        ))}
                        <td><Sparkline values={values} /><Trend values={values} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
