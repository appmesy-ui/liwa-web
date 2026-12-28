"use client";

import { useCallback, useEffect, useState } from "react";
import { formatCalendarDate, formatPlantClock } from "@/lib/plant-time";

type Stop = { start_ts: string; end_ts: string; motivo: string; line_ids: string[] };
type Line = { id: string; code: string; name: string };

const REASONS = ["Descanso", "Limpieza", "Mantenimiento", "Reunión", "Otro"];
const small = "px-2 py-1 rounded-md border border-slate-700 hover:bg-slate-900 disabled:opacity-60";

/** Paros programados de un turno del calendario: verlos, añadirlos y quitarlos. */
export default function ShiftStops({ shiftId, zone, lines }: { shiftId: string; zone: string; lines: Line[] }) {
  const [stops, setStops] = useState<Stop[] | null>(null);
  const [shiftLines, setShiftLines] = useState<string[]>([]);
  const [ended, setEnded] = useState(false);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState(REASONS[0]);
  const [other, setOther] = useState("");
  const [lineIds, setLineIds] = useState<string[]>([]);
  const [following, setFollowing] = useState(false);
  const [removing, setRemoving] = useState<Stop | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/shifts/calendar/stops?shift_id=${shiftId}`);
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error);
      setStops(j.stops);
      setShiftLines(j.line_ids);
      setLineIds(j.line_ids);
      setEnded(j.ended);
    } catch (e: any) {
      setStops([]);
      setMsg(e?.message || "No se han podido leer los paros programados.");
    }
  }, [shiftId]);

  useEffect(() => { load(); }, [load]);

  async function send(method: "POST" | "DELETE", body: object, done: (j: any) => string) {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/shifts/calendar/stops", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shift_id: shiftId, ...body }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || "No se ha podido guardar.");
      setOpen(false);
      setRemoving(null);
      await load();
      setMsg(done(j));
    } catch (e: any) {
      setMsg(e?.message || "No se ha podido guardar.");
    } finally {
      setBusy(false);
    }
  }

  const add = () => {
    const motivo = reason === "Otro" ? other.trim() : reason;
    if (!from || !to) return setMsg("Indica a qué hora empieza y termina el paro.");
    if (!motivo) return setMsg("Indica el motivo del paro.");
    if (!lineIds.length) return setMsg("Selecciona al menos una línea.");
    send("POST", { from, to, motivo, line_ids: lineIds, following }, (j) => {
      const skipped = j.skipped as { date: string; reason: string }[];
      return (j.created === 1 ? "Paro guardado." : `Paro guardado en ${j.created} turnos.`) +
        (skipped.length ? ` ${skipped.length} sin cambios: ${formatCalendarDate(skipped[0].date)} (${skipped[0].reason.replace(/\.$/, "")})${skipped.length > 1 ? "…" : "."}` : "");
    });
  };
  const remove = (all: boolean) => removing && send("DELETE",
    { start_ts: removing.start_ts, end_ts: removing.end_ts, motivo: removing.motivo, following: all },
    (j) => (j.deleted === 1 ? "Paro quitado." : `Paro quitado de ${j.deleted} turnos.`));

  const choices = lines.filter((l) => shiftLines.includes(l.id));

  return (
    <div className="border-t border-slate-800 pt-2 space-y-2 text-xs" data-testid="shift-stops">
      <div className="flex items-center justify-between">
        <span className="text-slate-400">Paros programados</span>
        {!ended && !open && stops && (
          <button type="button" className="text-sky-400 hover:text-sky-300" onClick={() => { setOpen(true); setMsg(""); }}>
            Añadir paro
          </button>
        )}
      </div>

      {stops === null ? <div className="text-slate-500">Cargando…</div> : !stops.length && !open && (
        <div className="text-slate-500">Ninguno apuntado.</div>
      )}
      {stops?.map((s) => (
        <div key={s.start_ts + s.end_ts + s.motivo} className="flex items-center justify-between gap-2">
          <span>
            {formatPlantClock(s.start_ts, zone)}–{formatPlantClock(s.end_ts, zone)} · {s.motivo}
            {s.line_ids.length < shiftLines.length &&
              ` · ${choices.filter((l) => s.line_ids.includes(l.id)).map((l) => l.code).join(", ")}`}
          </span>
          {!ended && (
            <button type="button" className="text-red-400 hover:text-red-300" disabled={busy}
              onClick={() => { setRemoving(s); setMsg(""); }}>Quitar</button>
          )}
        </div>
      ))}

      {removing && (
        <div className="rounded-md border border-red-900 p-2 space-y-2">
          <div>¿De qué turnos quieres quitar «{removing.motivo}»?</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={small} disabled={busy} onClick={() => remove(false)}>Solo de este</button>
            <button type="button" className={small} disabled={busy} onClick={() => remove(true)}>De este y los siguientes</button>
            <button type="button" className={small} onClick={() => setRemoving(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {open && (
        <div className="rounded-md border border-slate-800 p-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1"><span className="text-slate-400">Desde</span>
              <input type="time" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="space-y-1"><span className="text-slate-400">Hasta</span>
              <input type="time" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <label className="block space-y-1"><span className="text-slate-400">Motivo</span>
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map((r) => <option key={r}>{r}</option>)}
            </select></label>
          {reason === "Otro" && (
            <input className="input" placeholder="Escribe el motivo" maxLength={80} value={other} onChange={(e) => setOther(e.target.value)} />
          )}
          {choices.length > 1 && (
            <div className="flex flex-wrap gap-3">
              {choices.map((l) => (
                <label key={l.id} className="inline-flex items-center gap-1">
                  <input type="checkbox" className="!w-auto" checked={lineIds.includes(l.id)}
                    onChange={(e) => setLineIds((p) => e.target.checked ? [...p, l.id] : p.filter((x) => x !== l.id))} />
                  <span>{l.code} · {l.name}</span>
                </label>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" className="!w-auto" checked={following} onChange={(e) => setFollowing(e.target.checked)} />
            <span>También en los siguientes turnos de este tipo ya creados</span>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className={small} disabled={busy} onClick={() => { setOpen(false); setMsg(""); }}>Cancelar</button>
            <button type="button" className="px-2 py-1 rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-60"
              disabled={busy} onClick={add}>Guardar paro</button>
          </div>
        </div>
      )}
      {msg && <div role="status" className="text-slate-200">{msg}</div>}
    </div>
  );
}
