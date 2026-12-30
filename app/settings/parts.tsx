import { ComponentProps, FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { Chevron } from "@/app/dashboard/_detail/parts";
import d from "@/app/dashboard/dashboard.module.css";
import c from "./settings.module.css";

export type Plant = { id: string; name: string; timezone: string | null };
export type Line = { id: string; plant_id: string | null; code: string; name: string; is_active: boolean | null };
export type Org = { id: string; plants: Plant[] };
export type SectionProps = { org: Org; onPlants: (plants: Plant[]) => void };

export const db = () => (createClientComponentClient() as any).schema("liwa");

/** El fallo de la base en palabras de quien lo lee. */
export function friendly(e: { message?: string; code?: string } | null): string {
  const msg = String(e?.message ?? "").toLowerCase();
  const taken = (what: string) => `Ya existe ${what}.`;
  if (msg.includes("liwa_lines_plant_code_unq")) return taken("una línea con ese código en esta planta");
  if (msg.includes("liwa_lines_plant_name_unq")) return taken("una línea con ese nombre en esta planta");
  if (msg.includes("liwa_machines_line_code_unq")) return taken("una máquina con ese código en esta línea");
  if (msg.includes("liwa_machines_line_name_unq")) return taken("una máquina con ese nombre en esta línea");
  if (msg.includes("machines_ideal_cycle_positive")) return "El ciclo ideal debe ser mayor que 0.";
  if (msg.includes("duplicate key value")) return msg.includes("shift_templates") ? taken("un turno con ese nombre en esta planta") : taken("otro con esos datos");
  if (e?.code === "42501") return "No tienes permiso para cambiarlo.";
  return e?.message || "No se ha podido guardar.";
}

/** Guarda y devuelve las filas cambiadas. Sin permiso, la base no da error: no cambia ninguna. */
export async function write<T = { id: string }>(query: PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new Error(friendly(error));
  if (!data?.length) throw new Error("No tienes permiso para cambiarlo.");
  return data;
}

export async function api(url: string, method = "GET", body?: object) {
  const res = await fetch(url, { method, cache: "no-store", ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.ok === false) throw new Error(json?.error || "No se ha podido completar.");
  return json;
}

/** Una acción cada vez, con su error a la vista. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e: any) {
      setError(e?.message || "No se ha podido guardar.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressed = useRef(false); // seleccionar texto y soltar fuera no cierra
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className={c.dialog} aria-label={title} onClose={onClose}
      onPointerDown={(e) => { pressed.current = e.target === dialog.current; }}
      onClick={(e) => pressed.current && e.target === dialog.current && dialog.current?.close()}>
      <header>
        <h2>{title}</h2>
        <button type="button" className={c.close} aria-label="Cerrar" onClick={() => dialog.current?.close()}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m1 1 10 10M11 1 1 11" /></svg>
        </button>
      </header>
      {children}
    </dialog>
  );
}

/** Los campos de una ventana, con Guardar siempre a la vista. */
export function Form({ action, error, busy, save = "Guardar", disabled, onSubmit, children }: {
  action?: ReactNode; error: string | null; busy: boolean; save?: string; disabled?: boolean; onSubmit: () => void; children: ReactNode;
}) {
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit(); };
  return (
    <form className={c.form} onSubmit={submit}>
      <div className={c.fields}>{children}</div>
      <footer>
        {error && <p role="alert" className={c.error}>{error}</p>}
        <div>{action}<button type="submit" className={d.solid} disabled={busy || disabled}>{busy ? "Guardando…" : save}</button></div>
      </footer>
    </form>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className={c.field}><span>{label}</span>{children}</label>
);

export const Switch = (props: ComponentProps<"input">) => <input {...props} type="checkbox" role="switch" className={d.switch} />;

export const Check = ({ label, hint, ...props }: { label: string; hint?: string } & ComponentProps<"input">) => (
  <label className={c.check}><span>{label}{hint && <small>{hint}</small>}</span><Switch {...props} /></label>
);

/** Botones para elegir uno o varios. */
export function Chips<T extends string>({ label, options, on, onPick }: {
  label: string; options: [T, string][]; on: (value: T) => boolean; onPick: (value: T) => void;
}) {
  return (
    <div className={c.chips} role="group" aria-label={label}>
      <span>{label}</span>
      <div>{options.map(([value, text]) => (
        <button key={value} type="button" aria-pressed={on(value)} onClick={() => onPick(value)}>{text}</button>
      ))}</div>
    </div>
  );
}

export function Card({ title, action, error, children }: { title: string; action?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <section className={c.card} aria-label={title}>
      <header className={c.head}><h2>{title}</h2>{action}</header>
      {error && <p role="alert" className={c.error}>{error}</p>}
      {children}
    </section>
  );
}

export function Row({ lead, name, code, tag, detail, figure, note, toggle, actions, onEdit, off, ...rest }: {
  lead?: ReactNode; name: string; code?: string; tag?: string | false; detail?: ReactNode; figure?: string; note?: string | null;
  toggle?: ReactNode; actions?: ReactNode; onEdit?: () => void; off?: boolean;
} & Omit<ComponentProps<"li">, "children">) {
  return (
    <li className={c.row} data-off={off} {...rest}>
      {lead}
      <div className={c.name}>
        <b>{name}{code && <em>{code}</em>}{tag && <span>{tag}</span>}</b>
        {detail && <p>{detail}</p>}
      </div>
      {figure && <span className={c.figure}>{figure}{note && <small>{note}</small>}</span>}
      <div className={c.actions}>
        {actions}
        {onEdit && <button type="button" className={c.link} onClick={onEdit}>Editar</button>}
        {toggle}
      </div>
      {onEdit && <><button type="button" className={c.cover} aria-label={`Editar ${name}`} onClick={onEdit} /><Chevron /></>}
    </li>
  );
}
