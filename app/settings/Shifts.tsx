import { CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import s from "@/app/dashboard/dashboard.module.css";
import { hoursLabel, shiftColors, shiftMinutes } from "@/lib/settings";
import { Card, Chips, Dialog, Field, Form, Line, Org, Row, SectionProps, api, db, friendly, useAction, write } from "./parts";
import c from "./settings.module.css";

type Shift = { id: string; plant_id: string; code: string; name: string; starts_at: string; ends_at: string };
type Draft = Omit<Shift, "id"> & { id?: string; lines: string[] };

function ShiftDialog({ org, lines, shifts, draft, onClose, onSaved }: {
  org: Org; lines: Line[]; shifts: Shift[]; draft: Draft; onClose: () => void; onSaved: () => void;
}) {
  const [v, setV] = useState(draft);
  const [removing, setRemoving] = useState(false);
  const { busy, error, setError, run } = useAction();
  const minutes = v.starts_at && v.ends_at ? shiftMinutes(v.starts_at, v.ends_at) : 0;
  const plantLines = lines.filter((l) => l.plant_id === v.plant_id);
  const table = () => db().from("shift_templates");

  const save = () => {
    const values = { code: v.code.trim(), name: v.name.trim(), starts_at: `${v.starts_at}:00`, ends_at: `${v.ends_at}:00` };
    if (!v.plant_id) return setError("Elige la planta.");
    if (!values.code || !values.name) return setError("Escribe el código y el nombre.");
    if (!minutes) return setError("Indica a qué hora empieza y termina.");
    if (shifts.some((t) => t.id !== v.id && t.plant_id === v.plant_id && t.code.toLowerCase() === values.code.toLowerCase())) return setError("Ya existe un turno con ese código.");
    run(async () => {
      let id = v.id;
      if (id) await write(table().update(values).eq("id", id).select("id"));
      else {
        // El nombre es único por planta también entre los eliminados: si existe, se recupera.
        const revived = await table().update({ ...values, is_active: true }).eq("org_id", org.id).eq("plant_id", v.plant_id)
          .eq("name", values.name).eq("is_active", false).select("id");
        if (revived.error) throw new Error(friendly(revived.error));
        id = revived.data[0]?.id
          ?? (await write(table().insert({ org_id: org.id, plant_id: v.plant_id, ...values, is_active: true }).select("id")))[0].id;
        setV((now) => ({ ...now, id })); // si fallan las líneas, al reintentar no se crea otro
      }
      await api(`/api/shifts/templates/${id}/lines`, "POST", { lineIds: v.lines.filter((x) => plantLines.some((l) => l.id === x)) });
      onSaved();
    });
  };
  const remove = () => run(async () => {
    await write(table().update({ is_active: false }).eq("id", v.id).select("id"));
    onSaved();
  });

  return (
    <Dialog title={draft.id ? draft.name : "Nuevo turno"} onClose={onClose}>
      <Form error={error} busy={busy} onSubmit={save}
        action={draft.id && (removing
          ? <span className={c.confirm}>¿Eliminarlo? <button type="button" disabled={busy} onClick={remove}>Sí, eliminar</button></span>
          : <button type="button" className={c.remove} onClick={() => setRemoving(true)}>Eliminar</button>)}>
        {org.plants.length > 1 && !draft.id && (
          <Field label="Planta">
            <select value={v.plant_id} onChange={(e) => setV({ ...v, plant_id: e.target.value })}>
              <option value="">Elige una planta</option>
              {org.plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <div className={c.two}>
          <Field label="Nombre"><input autoFocus={!draft.id} value={v.name} placeholder="Mañana" onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Código"><input value={v.code} placeholder="M" onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
        </div>
        <div className={c.half}>
          <Field label="Empieza"><input type="time" value={v.starts_at} onChange={(e) => setV({ ...v, starts_at: e.target.value })} /></Field>
          <Field label="Termina"><input type="time" value={v.ends_at} onChange={(e) => setV({ ...v, ends_at: e.target.value })} /></Field>
        </div>
        {minutes > 0 && <p className={c.hint}>{hoursLabel(minutes)}{v.ends_at < v.starts_at && ", termina al día siguiente"}</p>}
        {plantLines.length > 0 && (
          <Chips label="Líneas habituales" options={plantLines.map((l) => [l.id, l.code])} on={(id) => v.lines.includes(id)}
            onPick={(id) => setV({ ...v, lines: v.lines.includes(id) ? v.lines.filter((x) => x !== id) : [...v.lines, id] })} />
        )}
        {draft.id && <p className={c.hint}>Los turnos que ya están en el calendario no cambian.</p>}
      </Form>
    </Dialog>
  );
}

export function Shifts({ org }: SectionProps) {
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [usual, setUsual] = useState<{ template_id: string; line_id: string }[]>([]);
  const [open, setOpen] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [t, l, u] = await Promise.all([
      db().from("shift_templates").select("id, plant_id, code, name, starts_at, ends_at").eq("org_id", org.id).eq("is_active", true).order("starts_at"),
      db().from("lines").select("id, plant_id, code, name, is_active").eq("org_id", org.id).eq("is_active", true).order("code"),
      db().from("shift_template_lines").select("template_id, line_id").eq("org_id", org.id),
    ]);
    const bad = t.error ?? l.error ?? u.error;
    if (bad) return setError(friendly(bad));
    setShifts(t.data.map((x: any) => ({ ...x, code: x.code ?? "", name: x.name ?? "", starts_at: x.starts_at.slice(0, 5), ends_at: x.ends_at.slice(0, 5) })));
    setLines(l.data);
    setUsual(u.data);
  }, [org.id]);
  useEffect(() => { load(); }, [load]);

  const colors = useMemo(() => shiftColors((shifts ?? []).map((t) => t.id)), [shifts]);
  const linesOf = (id: string) => lines.filter((l) => usual.some((u) => u.template_id === id && u.line_id === l.id));

  return (
    <Card title="Turnos" error={error} action={
      <button type="button" className={s.solid} onClick={() => setOpen({ plant_id: org.plants.length === 1 ? org.plants[0].id : "", code: "", name: "", starts_at: "06:00", ends_at: "14:00", lines: [] })}>Nuevo turno</button>
    }>
      {shifts && !shifts.length && <p className={c.empty}>Aún no hay turnos.</p>}
      <ul>
        {shifts?.map((t) => (
          <Row key={t.id} name={t.name} code={t.code} lead={<i className={c.mark} style={{ "--c": colors.get(t.id) } as CSSProperties} />}
            detail={[org.plants.length > 1 && org.plants.find((p) => p.id === t.plant_id)?.name,
              linesOf(t.id).length ? `Líneas habituales: ${linesOf(t.id).map((l) => l.code).join(", ")}` : "Sin líneas habituales"].filter(Boolean).join(" · ")}
            figure={`${t.starts_at} a ${t.ends_at}`} note={hoursLabel(shiftMinutes(t.starts_at, t.ends_at))}
            onEdit={() => setOpen({ ...t, lines: linesOf(t.id).map((l) => l.id) })} />
        ))}
      </ul>
      {open && <ShiftDialog org={org} lines={lines} shifts={shifts ?? []} draft={open} onClose={() => { setOpen(null); load(); }} onSaved={() => { setOpen(null); load(); }} />}
    </Card>
  );
}
