import { CSSProperties, useCallback, useEffect, useState } from "react";
import { Chevron } from "@/app/dashboard/_detail/parts";
import { readable } from "@/lib/pending";
import { Card, Check, Dialog, Field, Form, Org, SectionProps, db, friendly, useAction, write } from "./parts";
import c from "./settings.module.css";

type Cause = { id: string; parent_id: string | null; name: string; is_active: boolean; requires_detail: boolean; is_planned: boolean };
type Draft = Omit<Cause, "id"> & { id?: string };
const FIELDS = "id, parent_id, name, is_active, requires_detail, is_planned";

function CauseDialog({ org, causes, draft, title, onClose, onSaved }: {
  org: Org; causes: Cause[]; draft: Draft; title: string; onClose: () => void; onSaved: () => void;
}) {
  const [v, setV] = useState(draft);
  const { busy, error, setError, run } = useAction();
  const inside = causes.some((x) => x.parent_id === draft.id);
  const save = () => {
    const name = v.name.trim();
    if (!name) return setError("Escribe el nombre.");
    run(async () => {
      const values = { name, is_active: v.is_active, requires_detail: v.requires_detail, is_planned: v.is_planned };
      if (!draft.id) await write(db().from("taxonomy_nodes").insert({ org_id: org.id, parent_id: draft.parent_id, ...values }).select("id"));
      else {
        await write(db().from("taxonomy_nodes").update(values).eq("id", draft.id).select("id"));
        if (v.is_planned !== draft.is_planned && inside) {
          // El tipo se aplica también a todo lo que cuelga: el paro toma el de su último nivel.
          const ids = [draft.id];
          for (let i = 0; i < ids.length; i++) ids.push(...causes.filter((x) => x.parent_id === ids[i]).map((x) => x.id));
          await write(db().from("taxonomy_nodes").update({ is_planned: v.is_planned }).in("id", ids.slice(1)).select("id"));
        }
      }
      onSaved();
    });
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <Form error={error} busy={busy} onSubmit={save}>
        <Field label="Nombre"><input autoFocus={!draft.id} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Check label="Planificada" hint={inside ? "No descuenta del OEE. Cambia también las que contiene" : "No descuenta del OEE"} checked={v.is_planned} onChange={(e) => setV({ ...v, is_planned: e.target.checked })} />
        {draft.parent_id && <Check label="Pedir un detalle" checked={v.requires_detail} onChange={(e) => setV({ ...v, requires_detail: e.target.checked })} />}
        {draft.id && <Check label="Activa" checked={v.is_active} onChange={(e) => setV({ ...v, is_active: e.target.checked })} />}
        {draft.id && <p className={c.hint}>Los paros ya clasificados se quedan como están.</p>}
      </Form>
    </Dialog>
  );
}

/** Tipo, grupo y causa: lo que se elige al clasificar un paro. */
export function Causes({ org }: SectionProps) {
  const [causes, setCauses] = useState<Cause[] | null>(null);
  const [open, setOpen] = useState<{ draft: Draft; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: failed } = await db().from("taxonomy_nodes").select(FIELDS).eq("org_id", org.id).order("name").limit(5000);
    if (failed) setError(friendly(failed));
    else setCauses(data);
  }, [org.id]);
  useEffect(() => { load(); }, [load]);

  const inside = (id: string | null) => (causes ?? []).filter((x) => x.parent_id === id);
  const add = (title: string, parent?: Cause) => setOpen({ title, draft: { parent_id: parent?.id ?? null, name: "", is_active: true, requires_detail: false, is_planned: parent?.is_planned ?? false } });
  const edit = (x: Cause) => setOpen({ title: readable(x.name), draft: x });
  const types = inside(null).sort((a, b) => Number(a.is_planned) - Number(b.is_planned));

  return (
    <>
      {error && <p role="alert" className={`${c.card} ${c.error}`}>{error}</p>}
      <div className={c.types}>
        {types.map((t) => (
          <section key={t.id} className={c.card} aria-label={readable(t.name)} data-off={!t.is_active}>
            <header className={c.head}>
              <h2 className={c.type} style={{ "--c": t.is_planned ? "#5cc4ff" : "#ff7a85" } as CSSProperties}><button type="button" onClick={() => edit(t)}>{readable(t.name)}</button></h2>
              <button type="button" className={c.link} onClick={() => add("Nuevo grupo", t)}>Nuevo grupo</button>
            </header>
            {inside(t.id).map((g) => (
              <div key={g.id} className={c.group} data-off={!g.is_active}>
                <header><button type="button" onClick={() => edit(g)}>{g.name}</button><button type="button" className={c.link} aria-label={`Añadir causa a ${g.name}`} onClick={() => add("Nueva causa", g)}>Añadir</button></header>
                <ul>
                  {inside(g.id).map((x) => (
                    <li key={x.id} data-off={!x.is_active}><button type="button" onClick={() => edit(x)}><span>{x.name}{x.is_planned !== t.is_planned && <em>{x.is_planned ? "planificada" : "no planificada"}</em>}</span><Chevron /></button></li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
      {causes && !types.length && <Card title="Causas"><p className={c.empty}>Aún no hay causas.</p></Card>}
      {causes && <button type="button" className={`${c.link} ${c.below}`} onClick={() => add("Nuevo tipo")}>Nuevo tipo</button>}
      {open && causes && <CauseDialog org={org} causes={causes} {...open} onClose={() => { setOpen(null); load(); }} onSaved={() => { setOpen(null); load(); }} />}
    </>
  );
}
