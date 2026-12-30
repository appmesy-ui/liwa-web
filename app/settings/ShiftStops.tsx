import { useCallback, useEffect, useState } from "react";
import { formatCalendarDate, formatPlantClock } from "@/lib/plant-time";
import { Check, Chips, Dialog, Field, Form, Line, api, useAction } from "./parts";
import c from "./settings.module.css";

type Stop = { start_ts: string; end_ts: string; motivo: string; line_ids: string[] };
const REASONS = ["Descanso", "Limpieza", "Mantenimiento", "Reunión", "Otro"];
const URL = "/api/shifts/calendar/stops";

function AddStop({ shiftId, lines, onClose, onDone }: { shiftId: string; lines: Line[]; onClose: () => void; onDone: (message: string) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState(REASONS[0]);
  const [other, setOther] = useState("");
  const [lineIds, setLineIds] = useState(lines.map((l) => l.id));
  const [following, setFollowing] = useState(false);
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const motivo = reason === "Otro" ? other.trim() : reason;
    if (!from || !to) return setError("Indica a qué hora empieza y termina.");
    if (!motivo) return setError("Escribe el motivo.");
    if (!lineIds.length) return setError("Elige al menos una línea.");
    run(async () => {
      const j = await api(URL, "POST", { shift_id: shiftId, from, to, motivo, line_ids: lineIds, following });
      const skipped = j.skipped as { date: string; reason: string }[];
      onDone((j.created === 1 ? "Paro guardado." : `Paro guardado en ${j.created} turnos.`) +
        (skipped.length ? ` ${skipped.length} sin cambios: ${formatCalendarDate(skipped[0].date)} (${skipped[0].reason.replace(/\.$/, "")})${skipped.length > 1 ? "…" : "."}` : ""));
    });
  };
  return (
    <Dialog title="Añadir paro programado" onClose={onClose}>
      <Form error={error} busy={busy} onSubmit={save}>
        <Chips label="Motivo" options={REASONS.map((r) => [r, r])} on={(r) => r === reason} onPick={setReason} />
        {reason === "Otro" && <Field label="Cuál"><input autoFocus maxLength={80} value={other} onChange={(e) => setOther(e.target.value)} /></Field>}
        <div className={c.half}>
          <Field label="Empieza"><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Termina"><input type="time" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {lines.length > 1 && (
          <Chips label="Líneas" options={lines.map((l) => [l.id, l.code])} on={(id) => lineIds.includes(id)}
            onPick={(id) => setLineIds(lineIds.includes(id) ? lineIds.filter((x) => x !== id) : [...lineIds, id])} />
        )}
        <Check label="También en los siguientes" hint="Turnos de este tipo ya creados" checked={following} onChange={(e) => setFollowing(e.target.checked)} />
      </Form>
    </Dialog>
  );
}

function RemoveStop({ shiftId, stop, onClose, onDone }: { shiftId: string; stop: Stop; onClose: () => void; onDone: (message: string) => void }) {
  const { busy, error, run } = useAction();
  const remove = (following: boolean) => run(async () => {
    const j = await api(URL, "DELETE", { shift_id: shiftId, start_ts: stop.start_ts, end_ts: stop.end_ts, motivo: stop.motivo, following });
    onDone(j.deleted === 1 ? "Paro quitado." : `Paro quitado de ${j.deleted} turnos.`);
  });
  return (
    <Dialog title={`Quitar ${stop.motivo.toLowerCase()}`} onClose={onClose}>
      <div className={c.danger}>
        {error && <p role="alert" className={c.error}>{error}</p>}
        <button type="button" disabled={busy} onClick={() => remove(false)}>Solo de este turno</button>
        <button type="button" disabled={busy} onClick={() => remove(true)}>De este y los siguientes</button>
      </div>
    </Dialog>
  );
}

/** Paros programados de un turno del calendario: verlos, añadirlos y quitarlos. */
export function ShiftStops({ shiftId, zone, lines }: { shiftId: string; zone: string; lines: Line[] }) {
  const [data, setData] = useState<{ stops: Stop[]; line_ids: string[]; ended: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Stop | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api(`${URL}?shift_id=${shiftId}`)
    .then((j) => { setData(j); setError(null); }).catch((e) => setError(e.message)), [shiftId]);
  useEffect(() => { load(); }, [load]);

  const done = (text: string) => { setAdding(false); setRemoving(null); setMessage(text); load(); };
  const own = lines.filter((l) => data?.line_ids.includes(l.id));
  return (
    <div className={c.stops}>
      {data?.stops.map((x) => {
        const some = x.line_ids.length < data.line_ids.length && own.filter((l) => x.line_ids.includes(l.id)).map((l) => l.code).join(", ");
        return (
          <button key={x.start_ts + x.end_ts + x.motivo} type="button" disabled={data.ended} title={data.ended ? undefined : "Quitar"} onClick={() => setRemoving(x)}>
            <span>{x.motivo}{some && `, ${some}`}</span><span>{formatPlantClock(x.start_ts, zone)} a {formatPlantClock(x.end_ts, zone)}</span>
          </button>
        );
      })}
      {error && <p role="alert" className={c.error}>{error}</p>}
      {message && <p role="status" className={c.done}>{message}</p>}
      {data && !data.ended && <button type="button" className={c.link} onClick={() => { setMessage(null); setAdding(true); }}>Añadir paro programado</button>}
      {adding && <AddStop shiftId={shiftId} lines={own} onClose={() => setAdding(false)} onDone={done} />}
      {removing && <RemoveStop shiftId={shiftId} stop={removing} onClose={() => setRemoving(null)} onDone={done} />}
    </div>
  );
}
