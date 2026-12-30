import { KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import s from "@/app/dashboard/dashboard.module.css";
import { byLinePlace } from "@/lib/line-output";
import { moveMachine } from "@/lib/settings";
import { TabletCauses } from "./TabletCauses";
import { Card, Check, Dialog, Field, Form, Line, Org, Row, SectionProps, Switch, db, friendly, useAction, write } from "./parts";
import c from "./settings.module.css";

type Machine = {
  id: string; line_id: string | null; code: string; name: string; ideal_cycle_s: number | null;
  is_active: boolean | null; is_line_output: boolean; line_position: number | null;
};
type Draft = { machine?: Machine; line_id: string; code: string; name: string; cycle: string; output: boolean; active: boolean };

const place = (m: Machine) => ({ code: m.code, line_position: m.line_position, is_output: m.is_line_output });
const nf = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 3 });
const nf1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const pace = (cycle: number) => `${nf1.format(60 / cycle)} u/min`;
const cycleOf = (text: string) => Number(text.trim().replace(",", "."));

function MachineDialog({ org, lines, draft, onClose, onSaved, onTablet }: {
  org: Org; lines: Line[]; draft: Draft; onClose: () => void; onSaved: () => void; onTablet: (m: Machine) => void;
}) {
  const [v, setV] = useState(draft);
  const { busy, error, setError, run } = useAction();
  const old = draft.machine;
  const cycle = cycleOf(v.cycle);
  const save = () => {
    if (!v.line_id) return setError("Elige la línea.");
    if (!v.code.trim() || !v.name.trim()) return setError("Escribe el código y el nombre.");
    if (!(cycle > 0) || !Number.isFinite(cycle)) return setError("El ciclo ideal debe ser mayor que 0.");
    const values = { line_id: v.line_id, code: v.code.trim(), name: v.name.trim(), ideal_cycle_s: cycle, is_active: v.active, is_line_output: v.output };
    run(async () => {
      await write(old
        // En otra línea empieza sin puesto
        ? db().from("machines").update({ ...values, ...(v.line_id !== old.line_id && { line_position: null }) }).eq("id", old.id).select("id")
        : db().from("machines").insert({ org_id: org.id, ...values }).select("id"));
      onSaved();
    });
  };
  return (
    <Dialog title={old ? old.name : "Nueva máquina"} onClose={onClose}>
      <Form error={error} busy={busy} onSubmit={save}
        action={old && <button type="button" className={c.link} onClick={() => onTablet(old)}>Causas de la tablet</button>}>
        <div className={c.two}>
          <Field label="Nombre"><input autoFocus={!old} value={v.name} placeholder="Llenadora" onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Código"><input value={v.code} placeholder="LLE" onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
        </div>
        {(lines.length > 1 || !v.line_id) && (
          <Field label="Línea">
            <select value={v.line_id} onChange={(e) => setV({ ...v, line_id: e.target.value })}>
              <option value="">Elige una línea</option>
              {lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Ciclo ideal, segundos por unidad">
          <span className={c.beside}><input inputMode="decimal" value={v.cycle} onChange={(e) => setV({ ...v, cycle: e.target.value })} />{cycle > 0 && Number.isFinite(cycle) && <em>{pace(cycle)}</em>}</span>
        </Field>
        <Check label="Última de la línea" hint="Sus unidades buenas son las terminadas" checked={v.output} onChange={(e) => setV({ ...v, output: e.target.checked })} />
        {old && <Check label="Activa" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />}
      </Form>
    </Dialog>
  );
}

export function Machines({ org }: SectionProps) {
  const [machines, setMachines] = useState<Machine[] | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [open, setOpen] = useState<Draft | null>(null);
  const [tablet, setTablet] = useState<Machine | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const rows = useRef<Machine[]>([]); // el orden mientras se arrastra
  const { busy, error, setError, run } = useAction();

  const load = useCallback(async () => {
    const [m, l] = await Promise.all([
      db().from("machines").select("id, line_id, code, name, ideal_cycle_s, is_active, is_line_output, line_position").eq("org_id", org.id),
      db().from("lines").select("id, plant_id, code, name, is_active").eq("org_id", org.id).order("name"),
    ]);
    if (m.error || l.error) return setError(friendly(m.error ?? l.error));
    const at = new Map((l.data as Line[]).map((x, i) => [x.id, i]));
    const line = (x: Machine) => at.get(x.line_id ?? "") ?? Infinity;
    rows.current = (m.data as Machine[]).sort((a, b) => (line(a) === line(b) ? byLinePlace(place(a), place(b)) : line(a) - line(b)));
    setMachines(rows.current);
    setLines(l.data);
  }, [org.id, setError]);
  useEffect(() => { load(); }, [load]);

  const toggle = (m: Machine) => run(async () => {
    await write(db().from("machines").update({ is_active: !m.is_active }).eq("id", m.id).select("id"));
    await load();
  });

  const move = (id: string, over: string) => {
    const next = moveMachine(rows.current, id, over);
    if (next === rows.current) return false;
    rows.current = next;
    setMachines(next);
    return true;
  };
  const saveOrder = (id: string) => {
    const lineId = rows.current.find((m) => m.id === id)?.line_id;
    const changed = rows.current.filter((m) => m.line_id === lineId)
      .map((m, i) => ({ m, position: i + 1 })).filter(({ m, position }) => m.line_position !== position);
    if (!changed.length) return;
    run(async () => {
      try {
        await Promise.all(changed.map(({ m, position }) => write(db().from("machines").update({ line_position: position }).eq("id", m.id).select("id"))));
      } finally {
        await load();
      }
    });
  };
  // Se escucha en la ventana: al cambiar de sitio, el botón se mueve en la página y perdería el puntero.
  const drag = (id: string) => {
    if (busy) return;
    const stop = new AbortController();
    const end = () => { stop.abort(); setDragging(null); saveOrder(id); };
    setDragging(id);
    window.addEventListener("pointermove", (e) => {
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-machine]")?.dataset.machine;
      if (over && over !== id) move(id, over);
    }, stop);
    window.addEventListener("pointerup", end, stop);
    window.addEventListener("pointercancel", end, stop);
  };
  const keys = (e: KeyboardEvent, id: string) => {
    const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const over = rows.current[rows.current.findIndex((m) => m.id === id) + step];
    if (!busy && over && move(id, over.id)) saveOrder(id);
  };

  const names = new Map(lines.map((l) => [l.id, l.name]));
  return (
    <Card title="Máquinas" error={error} action={
      <button type="button" className={s.solid} onClick={() => setOpen({ line_id: lines.length === 1 ? lines[0].id : "", code: "", name: "", cycle: "", output: false, active: true })}>Nueva máquina</button>
    }>
      {machines && !machines.length && <p className={c.empty}>Aún no hay máquinas.</p>}
      <ul>
        {machines?.map((m) => (
          <Row key={m.id} data-machine={m.id} data-dragging={dragging === m.id} name={m.name} code={m.code} off={!m.is_active}
            tag={m.is_line_output && "Última de la línea"} detail={names.get(m.line_id ?? "") ?? "Sin línea"}
            figure={m.ideal_cycle_s ? pace(m.ideal_cycle_s) : "—"} note={m.ideal_cycle_s ? `${nf.format(m.ideal_cycle_s)} s por unidad` : null}
            lead={
              <button type="button" className={c.grip} aria-label={`Mover ${m.name}`} title={m.is_line_output ? "La última va siempre al final" : "Arrastra para cambiar el orden"}
                disabled={m.is_line_output || !m.line_id} onKeyDown={(e) => keys(e, m.id)}
                onPointerDown={(e) => { e.preventDefault(); drag(m.id); }}>
                <svg viewBox="0 0 16 12" aria-hidden="true"><path d="M1 2h14M1 6h14M1 10h14" /></svg>
              </button>
            }
            actions={<button type="button" className={c.link} onClick={() => setTablet(m)}>Tablet</button>}
            onEdit={() => setOpen({ machine: m, line_id: m.line_id ?? "", code: m.code, name: m.name, cycle: String(m.ideal_cycle_s ?? "").replace(".", ","), output: m.is_line_output, active: !!m.is_active })}
            toggle={<Switch aria-label={`${m.name}, activa`} checked={!!m.is_active} disabled={busy} onChange={() => toggle(m)} />} />
        ))}
      </ul>
      {open && <MachineDialog org={org} lines={lines} draft={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load(); }}
        onTablet={(m) => { setOpen(null); setTablet(m); }} />}
      {tablet && <TabletCauses machine={tablet} onClose={() => setTablet(null)} />}
    </Card>
  );
}
