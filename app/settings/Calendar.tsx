import { CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import s from "@/app/dashboard/dashboard.module.css";
import { formatCalendarDate, formatPlantClock, plantCalendarDate } from "@/lib/plant-time";
import { addMonths, monthDays, shiftColors } from "@/lib/settings";
import { ShiftStops } from "./ShiftStops";
import { Card, Check, Chips, Dialog, Field, Form, Line, Plant, SectionProps, api, db, friendly, useAction, write } from "./parts";
import c from "./settings.module.css";

type Shift = {
  id: string; template_id: string | null; template_code: string | null; template_name: string | null;
  starts_at: string; ends_at: string; timezone: string | null; time_basis: string; line_ids: string[];
};
type Template = { id: string; code: string; name: string };
const WEEK = [["1", "L"], ["2", "M"], ["3", "X"], ["4", "J"], ["5", "V"], ["6", "S"], ["7", "D"]] as [string, string][];
const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
const text = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-ES", { ...options, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const dayName = (iso: string) => upper(`${text(iso, { weekday: "long" })} ${Number(iso.slice(8))}`);

function AddShift({ plant, day, templates, lines, usual, onClose, onDone }: {
  plant: Plant; day: string; templates: Template[]; lines: Line[]; usual: Map<string, string[]>; onClose: () => void; onDone: (message: string) => void;
}) {
  const [template, setTemplate] = useState("");
  const [lineIds, setLineIds] = useState<string[]>([]); // ninguna: toda la planta
  const [repeat, setRepeat] = useState(false);
  const [until, setUntil] = useState("");
  const [weekdays, setWeekdays] = useState(["1", "2", "3", "4", "5"]);
  const { busy, error, setError, run } = useAction();

  const choose = (id: string) => {
    setTemplate(id);
    setLineIds((usual.get(id) ?? []).filter((x) => lines.some((l) => l.id === x)));
  };
  const save = () => {
    if (!template) return setError("Elige el turno.");
    if (repeat && (!until || until < day)) return setError("Elige hasta qué día se repite.");
    if (repeat && !weekdays.length) return setError("Elige al menos un día de la semana.");
    run(async () => {
      const j = await api("/api/shifts/calendar/instances", "POST", {
        mode: "create", plant_id: plant.id, date: day, template_id: template,
        scope: lineIds.length ? "lines" : "plant", line_ids: lineIds,
        ...(repeat ? { until, weekdays: weekdays.map(Number) } : {}),
      });
      const skipped = (j.skipped ?? []) as { date: string; reason: string }[];
      onDone([
        j.created === 1 ? "Turno creado." : `${j.created} turnos creados.`,
        skipped.length > 0 && `${skipped.length} ${skipped.length === 1 ? "día saltado" : "días saltados"}: ${
          skipped.slice(0, 5).map((x) => `${formatCalendarDate(x.date)} (${x.reason.replace(/\.$/, "")})`).join(", ")}${skipped.length > 5 ? "…" : "."}`,
      ].filter(Boolean).join(" "));
    });
  };

  return (
    <Dialog title={`Añadir turno, ${dayName(day).toLowerCase()}`} onClose={onClose}>
      <Form error={error} busy={busy} save="Añadir" disabled={!templates.length} onSubmit={save}>
        {templates.length ? <Chips label="Turno" options={templates.map((t) => [t.id, t.name])} on={(id) => id === template} onPick={choose} />
          : <p className={c.hint}>Crea antes los turnos en la sección Turnos.</p>}
        {lines.length > 0 && (
          <Chips label="Líneas" options={[["", "Toda la planta"], ...lines.map((l) => [l.id, l.code] as [string, string])]}
            on={(id) => (id ? lineIds.includes(id) : !lineIds.length)}
            onPick={(id) => setLineIds(!id ? [] : lineIds.includes(id) ? lineIds.filter((x) => x !== id) : [...lineIds, id])} />
        )}
        <Check label="Repetir" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
        {repeat && <>
          <Chips label="Días" options={WEEK} on={(d) => weekdays.includes(d)}
            onPick={(d) => setWeekdays(weekdays.includes(d) ? weekdays.filter((x) => x !== d) : [...weekdays, d])} />
          <Field label="Hasta, seis meses como máximo"><input type="date" min={day} value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
        </>}
      </Form>
    </Dialog>
  );
}

function EditShift({ shift, day, templates, onClose, onDone }: {
  shift: Shift; day: string; templates: Template[]; onClose: () => void; onDone: (message: string) => void;
}) {
  const [template, setTemplate] = useState(shift.template_id ?? "");
  const [removing, setRemoving] = useState(false);
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    await api("/api/shifts/calendar/instances", "POST", { mode: "edit", instance_id: shift.id, template_id: template });
    onDone("Turno cambiado.");
  });
  const remove = (following: boolean) => run(async () => {
    const j = await api("/api/shifts/calendar/instances", "DELETE", { id: shift.id, following });
    onDone((j.deleted === 1 ? "Turno eliminado." : `${j.deleted} turnos eliminados.`) +
      (j.kept ? ` ${j.kept} con datos se ${j.kept === 1 ? "ha conservado" : "han conservado"}.` : ""));
  });
  return (
    <Dialog title={`${shift.template_name ?? "Turno"}, ${dayName(day).toLowerCase()}`} onClose={onClose}>
      <Form error={error} busy={busy} disabled={!template || template === shift.template_id} onSubmit={save}
        action={!removing && <button type="button" className={c.remove} onClick={() => setRemoving(true)}>Eliminar</button>}>
        <Chips label="Cambiar por" options={templates.map((t) => [t.id, t.name])} on={(id) => id === template} onPick={setTemplate} />
        {removing && (
          <div className={c.danger}>
            <p>Los turnos con producción o paros no se borran.</p>
            <button type="button" disabled={busy} onClick={() => remove(false)}>Eliminar solo este día</button>
            <button type="button" disabled={busy} onClick={() => remove(true)}>Eliminar este y los siguientes</button>
          </div>
        )}
      </Form>
    </Dialog>
  );
}

/** Sin zona horaria no se pueden crear turnos. */
function ZoneForm({ plant, onSaved }: { plant: Plant; onSaved: (timezone: string) => void }) {
  const zones = useMemo(() => Intl.supportedValuesOf("timeZone"), []);
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const { busy, error, run } = useAction();
  return (
    <Card title="Zona horaria de la planta">
      <Form error={error} busy={busy} onSubmit={() => run(async () => {
        await write(db().from("plants").update({ timezone: zone }).eq("id", plant.id).is("timezone", null).select("id"));
        onSaved(zone);
      })}>
        <Field label="Zona">
          <select value={zone} onChange={(e) => setZone(e.target.value)}>{[...new Set([zone, ...zones])].map((z) => <option key={z}>{z}</option>)}</select>
        </Field>
      </Form>
    </Card>
  );
}

function PlantCalendar({ plant }: { plant: Plant & { timezone: string } }) {
  const today = plantCalendarDate(Date.now(), plant.timezone);
  const [day, setDay] = useState(today);
  const month = day.slice(0, 7);
  const [days, setDays] = useState<Map<string, Shift[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [usual, setUsual] = useState<Map<string, string[]>>(new Map());
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Shift | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(`/api/shifts/calendar?plant_id=${plant.id}&from=${month}-01&to=${monthDays(month).at(-1)}`)
      .then((j) => { if (alive) { setDays(new Map(j.days.map((x: { date: string; instances: Shift[] }) => [x.date, x.instances]))); setError(null); } })
      .catch((e) => { if (alive) { setDays(new Map()); setError(e.message); } })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [plant.id, month, version]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      db().from("shift_templates").select("id, code, name").eq("plant_id", plant.id).eq("is_active", true).order("starts_at"),
      db().from("lines").select("id, plant_id, code, name, is_active").eq("plant_id", plant.id).eq("is_active", true).order("code"),
      db().from("shift_template_lines").select("template_id, line_id").eq("plant_id", plant.id),
    ]).then(([t, l, u]) => {
      if (!alive) return;
      const bad = t.error ?? l.error ?? u.error;
      if (bad) return setError(friendly(bad));
      setTemplates(t.data);
      setLines(l.data);
      const map = new Map<string, string[]>();
      for (const x of u.data) map.set(x.template_id, [...(map.get(x.template_id) ?? []), x.line_id]);
      setUsual(map);
    });
    return () => { alive = false; };
  }, [plant.id]);

  const all = useMemo(() => [...days.values()].flat(), [days]);
  const colors = useMemo(() => shiftColors([...templates.map((t) => t.id), ...all.map((x) => x.template_id ?? "")]), [templates, all]);
  const legend = new Map(all.map((x) => [x.template_id ?? "", x.template_name ?? "Sin nombre"]));
  const color = (x: { template_id: string | null }) => ({ "--c": colors.get(x.template_id ?? "") }) as CSSProperties;
  const pick = (next: string) => { setDay(next); setMessage(null); };
  const turn = (count: number) => { const next = addMonths(month, count); pick(next === today.slice(0, 7) ? today : `${next}-01`); };
  const done = useCallback((text: string) => { setAdding(false); setEditing(null); setMessage(text); setVersion((v) => v + 1); }, []);
  const where = (x: Shift) => {
    const codes = lines.filter((l) => x.line_ids.includes(l.id)).map((l) => l.code);
    return !x.line_ids.length ? "toda la planta" : `${x.line_ids.length === 1 ? "línea" : "líneas"} ${codes.join(", ") || x.line_ids.length}`;
  };
  const shifts = days.get(day) ?? [];

  return (
    <div className={c.calendar}>
      <section className={c.card} aria-label="Calendario" aria-busy={loading}>
        <div className={c.month}>
          <button type="button" aria-label="Mes anterior" onClick={() => turn(-1)}><svg viewBox="0 0 8 12" aria-hidden="true"><path d="M6.5 1.5 2 6l4.5 4.5" /></svg></button>
          <h2>{upper(text(`${month}-01`, { month: "long" }))} {month.slice(0, 4)}</h2>
          <button type="button" aria-label="Mes siguiente" onClick={() => turn(1)}><svg viewBox="0 0 8 12" aria-hidden="true"><path d="M1.5 1.5 6 6l-4.5 4.5" /></svg></button>
        </div>
        {error && <p role="alert" className={c.error}>{error}</p>}
        <div className={c.grid} data-loading={loading}>
          {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((x) => <span key={x}>{x}</span>)}
          {monthDays(month).map((iso, i) => iso ? (
            <button key={iso} type="button" aria-pressed={iso === day} data-some={!!days.get(iso)?.length} data-today={iso === today}
              aria-label={`${dayName(iso)}, ${days.get(iso)?.length ?? 0} turnos`} onClick={() => pick(iso)}>
              {Number(iso.slice(8))}
              <div>{days.get(iso)?.slice(0, 4).map((x) => <i key={x.id} style={color(x)} />)}</div>
            </button>
          ) : <div key={i} />)}
        </div>
        {legend.size > 0 && (
          <div className={c.legend}>{[...legend].map(([id, name]) => <span key={id}><i style={{ "--c": colors.get(id) } as CSSProperties} />{name}</span>)}</div>
        )}
      </section>
      <Card title={dayName(day)}>
        {message && <p role="status" className={c.done}>{message}</p>}
        {!shifts.length && !loading && !error && <p className={c.empty}>Sin turnos.</p>}
        {shifts.map((x) => (
          <article key={x.id} className={c.shift}>
            <header>
              <i className={c.mark} style={color(x)} />
              <div>
                <b>{x.template_name ?? "Sin nombre"}</b>
                <p>{formatPlantClock(x.starts_at, x.timezone ?? "UTC")} a {formatPlantClock(x.ends_at, x.timezone ?? "UTC")}, {where(x)}{x.time_basis !== "plant_local" && ", histórico"}</p>
              </div>
              <button type="button" className={c.link} onClick={() => setEditing(x)}>Editar</button>
            </header>
            <ShiftStops key={x.id + x.starts_at + x.ends_at} shiftId={x.id} zone={x.timezone ?? "UTC"} lines={lines} />
          </article>
        ))}
        <button type="button" className={`${s.solid} ${c.wide}`} onClick={() => setAdding(true)}>Añadir turno</button>
      </Card>
      {adding && <AddShift plant={plant} day={day} templates={templates} lines={lines} usual={usual} onClose={() => setAdding(false)} onDone={done} />}
      {editing && <EditShift shift={editing} day={day} templates={templates} onClose={() => setEditing(null)} onDone={done} />}
    </div>
  );
}

export function Calendar({ org, onPlants }: SectionProps) {
  const [plantId, setPlantId] = useState(org.plants[0]?.id ?? "");
  const plant = org.plants.find((p) => p.id === plantId);
  if (!plant) return <Card title="Calendario"><p className={c.empty}>Aún no hay ninguna planta.</p></Card>;
  return (
    <>
      {org.plants.length > 1 && (
        <select className={c.plant} aria-label="Planta" value={plantId} onChange={(e) => setPlantId(e.target.value)}>
          {org.plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      {plant.timezone
        ? <PlantCalendar key={plant.id} plant={{ ...plant, timezone: plant.timezone }} />
        : <ZoneForm key={plant.id} plant={plant} onSaved={(timezone) => onPlants(org.plants.map((p) => (p.id === plant.id ? { ...p, timezone } : p)))} />}
    </>
  );
}
