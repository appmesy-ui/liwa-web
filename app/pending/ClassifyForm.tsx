import { useEffect, useMemo, useState } from "react";
import { clock, day } from "@/app/dashboard/_detail/format";
import { CauseTree, PendingStop, causeTypes, joinNote, splitNote, stopLength } from "@/lib/pending";
import d from "@/app/dashboard/dashboard.module.css";
import p from "./pending.module.css";

type Event = {
  startup_gap?: boolean; plant_timezone?: string | null; started_at: string | null; ended_at: string | null; duration_s: number | null;
  notes: string | null; source: string | null; status: string | null; is_planned: boolean; line_name?: string | null; machine_name?: string | null;
};
type Learn = { said: string; is_planned: boolean; others: number };
export type Saved = { text: string; learned: boolean };

/** Un nivel del árbol. El último es el que se guarda. */
const Level = ({ name, items, on, onPick }: { name: string; items: string[]; on: number; onPick: (i: number) => void }) => (
  <div role="group" aria-label={name}>
    <h3>{name}</h3>
    <div>{items.map((item, i) => <button key={i} type="button" aria-pressed={i === on} onClick={() => onPick(i)}>{item}</button>)}</div>
  </div>
);

/** Un paro y las causas para clasificarlo con un toque. */
export function ClassifyForm({ id, stop, onSaved }: { id: string; stop?: PendingStop; onSaved: (result: Saved) => void }) {
  const [event, setEvent] = useState<Event | null>(null);
  const [tree, setTree] = useState<CauseTree[]>([]);
  const [learn, setLearn] = useState<Learn | null>(null);
  const [type, setType] = useState(0);
  const [group, setGroup] = useState(0);
  const [causeId, setCauseId] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const types = useMemo(() => causeTypes(tree), [tree]);
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/${encodeURIComponent(id)}/classify`, { cache: "no-store", signal: abort.signal })
      .then(async (r) => {
        const j = await r.json();
        if (abort.signal.aborted) return;
        if (!j?.ok) return setError(r.status === 404 ? "Este paro ya no existe." : "No se ha podido abrir el paro.");
        setEvent(j.event);
        setTree(j.taxonomy_tree ?? []);
        setLearn(j.learn ?? null);
        setNote(splitNote(j.event).note);
        setType(Math.max(0, causeTypes(j.taxonomy_tree ?? []).findIndex((t) => t.planned === j.event.is_planned)));
      })
      .catch(() => { if (!abort.signal.aborted) setError("No se ha podido abrir el paro."); });
    return () => abort.abort();
  }, [id]);

  const groups = types[type]?.groups ?? [];
  const causes = groups[group]?.causes ?? [];
  const cause = causes.find((c) => c.id === causeId) ?? null;
  // Solo se recuerda una causa final, sin detalle obligatorio y del mismo tipo que mandó la máquina.
  const canRemember = !!learn && !!cause && cause.final && !cause.detail && cause.planned === learn.is_planned;

  async function save() {
    if (!event || !cause) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/${encodeURIComponent(id)}/classify`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taxonomy_node_id: cause.id, notes: joinNote(event, note), remember: canRemember && remember }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        setSaving(false);
        return setError(res.status === 404 ? "No se ha guardado: el paro ya no existe o no tienes permiso para clasificarlo." : "No se ha podido guardar.");
      }
      const others = Number(j.learned?.others ?? 0);
      onSaved({
        learned: !!j.learned,
        text: j.learn_error ?? (!j.learned ? "Paro clasificado."
          : `Paro clasificado y causa aprendida${others ? `, también para ${others === 1 ? "otro paro" : `otros ${others} paros`} con el mismo texto` : ""}.`),
      });
    } catch {
      setSaving(false);
      setError("No se ha podido guardar. Comprueba la conexión.");
    }
  }

  const info = event ?? stop;
  if (!info) return <div className={p.body}>{error ? <p role="alert" className={p.error}>{error}</p> : <p className={p.empty}>Cargando…</p>}</div>;
  const zone = info.plant_timezone;
  const said = event ? splitNote(event).said : stop?.said;
  const at = (iso: string | null) => (iso ? clock(iso, zone) : "—");

  return (
    <>
      <div className={p.body}>
        <header className={p.head}>
          <div>
            <h2>{info.startup_gap ? "Arranque tardío" : stop?.machine_name ?? event?.machine_name ?? "—"}<em>{stop?.line_code ?? event?.line_name}</em></h2>
            <p>{info.started_at && `${day(info.started_at, zone)}, `}{at(info.started_at)} a {at(info.ended_at)}</p>
          </div>
          <div className={p.length}>{stopLength(info.duration_s).map(([n, unit]) => <span key={unit}>{n}<em>{unit}</em></span>)}</div>
        </header>
        {info.startup_gap && <p className={p.said}><small>Línea completa</small>Sin marcha registrada desde el inicio del turno</p>}
        {said && <p className={p.said}><small>Texto de la máquina</small>{said}</p>}

        {event && types.length === 0 && <p className={p.empty}>Aún no hay causas. Se crean en Configuración.</p>}
        {types.length > 0 && (
          <div className={p.tree}>
            <Level name="Tipo" items={types.map((t) => t.name)} on={type} onPick={(i) => { if (i !== type) { setType(i); setGroup(0); setCauseId(null); } }} />
            <Level name="Grupo" items={groups.map((g) => g.name ?? "Otras")} on={group} onPick={(i) => { if (i !== group) { setGroup(i); setCauseId(null); } }} />
            <Level name="Causa" items={causes.map((c) => c.name)} on={causes.findIndex((c) => c.id === causeId)} onPick={(i) => setCauseId(causes[i].id === causeId ? null : causes[i].id)} />
          </div>
        )}
        {event && (
          <label className={p.note}>
            <textarea rows={1} aria-label="Nota" placeholder={cause?.detail ? "Nota: esta causa pide un detalle" : "Nota"} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        )}
      </div>
      {event && (
        <footer className={p.foot}>
          {learn && (!cause || canRemember ? (
            <label className={p.remember}>
              <span>Recordar para los próximos paros con este texto{learn.others > 0 && (learn.others === 1 ? " y para el otro pendiente que lo tiene" : ` y para los otros ${learn.others} pendientes que lo tienen`)}</span>
              <input type="checkbox" role="switch" className={d.switch} checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            </label>
          ) : (
            <p className={p.remember}>{!cause.final ? "Para poder recordarla, elige una causa concreta." : "Esta causa se guarda solo en este paro."}</p>
          ))}
          {error && <p role="alert" className={p.error}>{error}</p>}
          <button type="button" className={p.save} disabled={!cause || saving} onClick={save}>{saving ? "Guardando…" : "Guardar"}</button>
        </footer>
      )}
      {!event && error && <footer className={p.foot}><p role="alert" className={p.error}>{error}</p></footer>}
    </>
  );
}
