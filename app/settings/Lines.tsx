import { useCallback, useEffect, useState } from "react";
import s from "@/app/dashboard/dashboard.module.css";
import { Card, Check, Dialog, Field, Form, Line, Org, Row, SectionProps, Switch, db, friendly, useAction, write } from "./parts";
import c from "./settings.module.css";

type Draft = { id?: string; plant_id: string; code: string; name: string; is_active: boolean };

function LineDialog({ org, line, onClose, onSaved }: { org: Org; line: Draft; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState(line);
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const values = { plant_id: v.plant_id, code: v.code.trim(), name: v.name.trim(), is_active: v.is_active };
    if (!values.plant_id) return setError("Elige la planta.");
    if (!values.code || !values.name) return setError("Escribe el código y el nombre.");
    run(async () => {
      await write(v.id
        ? db().from("lines").update(values).eq("id", v.id).select("id")
        : db().from("lines").insert({ org_id: org.id, ...values }).select("id"));
      onSaved();
    });
  };
  return (
    <Dialog title={v.id ? line.name : "Nueva línea"} onClose={onClose}>
      <Form error={error} busy={busy} onSubmit={save}>
        {org.plants.length > 1 && (
          <Field label="Planta">
            <select value={v.plant_id} onChange={(e) => setV({ ...v, plant_id: e.target.value })}>
              <option value="">Elige una planta</option>
              {org.plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <div className={c.two}>
          <Field label="Nombre"><input autoFocus={!v.id} value={v.name} placeholder="Línea 1" onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Código"><input value={v.code} placeholder="L1" onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
        </div>
        {v.id && <Check label="Activa" checked={v.is_active} onChange={(e) => setV({ ...v, is_active: e.target.checked })} />}
      </Form>
    </Dialog>
  );
}

export function Lines({ org }: SectionProps) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [open, setOpen] = useState<Draft | null>(null);
  const { busy, error, setError, run } = useAction();

  const load = useCallback(async () => {
    const { data, error: failed } = await db().from("lines").select("id, plant_id, code, name, is_active").eq("org_id", org.id).order("name");
    if (failed) setError(friendly(failed));
    else setLines(data ?? []);
  }, [org.id, setError]);
  useEffect(() => { load(); }, [load]);

  const toggle = (l: Line) => run(async () => {
    await write(db().from("lines").update({ is_active: !l.is_active }).eq("id", l.id).select("id"));
    await load();
  });

  return (
    <Card title="Líneas" error={error} action={
      <button type="button" className={s.solid} onClick={() => setOpen({ plant_id: org.plants.length === 1 ? org.plants[0].id : "", code: "", name: "", is_active: true })}>Nueva línea</button>
    }>
      {lines && !lines.length && <p className={c.empty}>Aún no hay líneas.</p>}
      <ul>
        {lines?.map((l) => (
          <Row key={l.id} name={l.name} code={l.code} off={!l.is_active}
            detail={org.plants.length > 1 ? org.plants.find((p) => p.id === l.plant_id)?.name : null}
            onEdit={() => setOpen({ ...l, plant_id: l.plant_id ?? "", is_active: !!l.is_active })}
            toggle={<Switch aria-label={`${l.name}, activa`} checked={!!l.is_active} disabled={busy} onChange={() => toggle(l)} />} />
        ))}
      </ul>
      {open && <LineDialog org={org} line={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load(); }} />}
    </Card>
  );
}
