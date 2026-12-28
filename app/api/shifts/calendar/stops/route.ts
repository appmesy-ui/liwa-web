// app/api/shifts/calendar/stops/route.ts
// Paros programados de un turno (descansos, limpiezas…). Cada paro se guarda por
// línea en planned_windows y el resto del turno queda como "Producción planificada",
// que es lo que el cálculo del OEE ya usa como tiempo planificado.
import { NextRequest, NextResponse } from "next/server";
import { requireOrg, requireOrgManager } from "@/lib/auth/org-access";
import { createClient } from "@supabase/supabase-js";
import { PLANNED_PRODUCTION, productionSpans, stopInShift, stopTag } from "@/lib/planned-stops";
import type { Span } from "@/lib/planned-stops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const PAGE = 1000;
const CHUNK = 50;

type Shift = {
  id: string; plant_id: string; template_id: string; shift_date: string;
  starts_at: string; ends_at: string; zone: string; lineIds: string[];
};
type Row = { id: string; line_id: string; start_ts: string; end_ts: string; motivo: string; notas: string | null };

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status });
const spanOf = (r: { start_ts: string; end_ts: string }): Span => ({ start: Date.parse(r.start_ts), end: Date.parse(r.end_ts) });
const iso = (ms: number) => new Date(ms).toISOString();

function getAdmin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Faltan variables de entorno de Supabase (SERVICE ROLE).");
  return createClient(url, key, { auth: { persistSession: false } }).schema("liwa" as any) as any;
}

async function allRows(query: (from: number, to: number) => any): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await query(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/** El turno pedido y, si se piden, los siguientes del mismo tipo. */
async function loadShifts(db: any, orgId: string, id: string, following: boolean): Promise<Shift[]> {
  const columns = "id, plant_id, template_id, shift_date, starts_at, ends_at, plants(timezone), shift_instance_lines(line_id)";
  const { data: own, error } = await db
    .from("shift_instances").select(columns).eq("id", id).eq("org_id", orgId).maybeSingle();
  if (error) throw error;
  if (!own) return [];
  const rows = following
    ? await allRows((a, b) => db.from("shift_instances").select(columns)
        .eq("org_id", orgId).eq("plant_id", own.plant_id).eq("template_id", own.template_id)
        .gte("shift_date", own.shift_date).order("shift_date").order("id").range(a, b))
    : [own];

  const { data: lines, error: lErr } = await db
    .from("lines").select("id").eq("org_id", orgId).eq("plant_id", own.plant_id).eq("is_active", true);
  if (lErr) throw lErr;
  const plantLines = (lines ?? []).map((l: any) => l.id as string);
  return rows.map((s: any) => ({
    ...s,
    zone: s.plants?.timezone ?? "UTC",
    lineIds: s.shift_instance_lines?.length ? s.shift_instance_lines.map((l: any) => l.line_id) : plantLines,
  }));
}

/** Ventanas de esos turnos, propias o llegadas desde la planta. */
async function loadWindows(db: any, orgId: string, shifts: Shift[]): Promise<Row[]> {
  const lineIds = Array.from(new Set(shifts.flatMap((s) => s.lineIds)));
  if (!lineIds.length) return [];
  const from = iso(Math.min(...shifts.map((s) => Date.parse(s.starts_at))));
  const to = iso(Math.max(...shifts.map((s) => Date.parse(s.ends_at))));
  return allRows((a, b) => db.from("planned_windows")
    .select("id, line_id, start_ts, end_ts, motivo, notas")
    .eq("org_id", orgId).in("line_id", lineIds).lt("start_ts", to).gt("end_ts", from)
    .order("start_ts").order("id").range(a, b));
}

async function removeWindows(db: any, orgId: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { error } = await db.from("planned_windows").delete().in("id", ids.slice(i, i + CHUNK)).eq("org_id", orgId);
    if (error) throw error;
  }
}

async function addWindows(db: any, rows: object[]): Promise<string[]> {
  if (!rows.length) return [];
  // Una sola inserción: o entran todas o ninguna.
  const { data, error } = await db.from("planned_windows").insert(rows).select("id");
  if (error) throw error;
  return data.map((r: any) => r.id);
}

/** Producción planificada de una línea en un turno, a partir de sus paros. */
function productionRows(orgId: string, shift: Shift, lineId: string, stops: Span[]) {
  if (!stops.length) return [];
  return productionSpans(spanOf({ start_ts: shift.starts_at, end_ts: shift.ends_at }), stops).map((p) => ({
    org_id: orgId, line_id: lineId, start_ts: iso(p.start), end_ts: iso(p.end),
    motivo: PLANNED_PRODUCTION, notas: stopTag(shift.id),
  }));
}

export async function GET(req: NextRequest) {
  try {
    const access = await requireOrg();
    if (access.ok === false) return access.response;
    const db = getAdmin();
    const id = new URL(req.url).searchParams.get("shift_id") ?? "";
    const [shift] = id ? await loadShifts(db, access.orgId, id, false) : [];
    if (!shift) return fail(404, "Turno no encontrado.");

    const stops = new Map<string, { start_ts: string; end_ts: string; motivo: string; line_ids: string[] }>();
    for (const w of await loadWindows(db, access.orgId, [shift])) {
      if (w.motivo === PLANNED_PRODUCTION || w.notas !== stopTag(shift.id)) continue;
      const key = `${w.start_ts}|${w.end_ts}|${w.motivo}`;
      const stop = stops.get(key) ?? { start_ts: w.start_ts, end_ts: w.end_ts, motivo: w.motivo, line_ids: [] };
      stop.line_ids.push(w.line_id);
      stops.set(key, stop);
    }
    return NextResponse.json({
      ok: true, line_ids: shift.lineIds, ended: Date.parse(shift.ends_at) <= Date.now(), stops: Array.from(stops.values()),
    });
  } catch (err: any) {
    console.error("GET /api/shifts/calendar/stops error", err);
    return fail(500, "No se han podido leer los paros programados.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const access = await requireOrgManager();
    if (access.ok === false) return access.response;
    const orgId = access.orgId;
    const body = await req.json().catch(() => null);
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    const motivo = typeof body?.motivo === "string" ? body.motivo.trim().slice(0, 80) : "";
    if (!body?.shift_id || !time.test(body.from) || !time.test(body.to)) return fail(400, "Indica a qué hora empieza y termina el paro.");
    if (!motivo) return fail(400, "Indica el motivo del paro.");
    if (motivo.toLowerCase() === PLANNED_PRODUCTION.toLowerCase()) return fail(400, "Ese motivo no es un paro.");

    const db = getAdmin();
    const shifts = await loadShifts(db, orgId, String(body.shift_id), body.following === true);
    if (!shifts.length) return fail(404, "Turno no encontrado.");
    const wanted: string[] = Array.isArray(body.line_ids) ? Array.from(new Set(body.line_ids.map(String))) : [];
    if (!wanted.length || wanted.some((l) => !shifts[0].lineIds.includes(l))) return fail(400, "Selecciona líneas de este turno.");

    const windows = await loadWindows(db, orgId, shifts);
    const skipped: { date: string; reason: string }[] = [];
    const insert: object[] = [];
    const replaced: string[] = [];
    let created = 0;
    for (const shift of shifts) {
      const skip = (reason: string) => skipped.push({ date: shift.shift_date, reason });
      const range = spanOf({ start_ts: shift.starts_at, end_ts: shift.ends_at });
      if (range.end <= Date.now()) { skip("El turno ya ha terminado."); continue; }
      const stop = stopInShift(range, body.from, body.to, shift.zone);
      if (!stop) { skip("El paro no cabe dentro del horario del turno."); continue; }
      const lineIds = wanted.filter((l) => shift.lineIds.includes(l));
      if (!lineIds.length) { skip("Ese turno no incluye esas líneas."); continue; }

      const inShift = windows.filter((w) => lineIds.includes(w.line_id) && Date.parse(w.start_ts) < range.end && Date.parse(w.end_ts) > range.start);
      if (inShift.some((w) => w.motivo === PLANNED_PRODUCTION && w.notas !== stopTag(shift.id))) {
        skip("La planta ya envía el horario de producción de ese turno."); continue;
      }
      const stops = inShift.filter((w) => w.motivo !== PLANNED_PRODUCTION && w.notas === stopTag(shift.id));
      if (stops.some((w) => spanOf(w).start < stop.end && spanOf(w).end > stop.start)) {
        skip("Se pisa con otro paro programado."); continue;
      }
      const rows = lineIds.map((l) => productionRows(orgId, shift, l, [...stops.filter((w) => w.line_id === l).map(spanOf), stop]));
      if (rows.some((r) => !r.length)) { skip("Los paros no pueden ocupar todo el turno."); continue; }

      replaced.push(...inShift.filter((w) => w.motivo === PLANNED_PRODUCTION).map((w) => w.id));
      insert.push(...rows.flat(), ...lineIds.map((line_id) => ({
        org_id: orgId, line_id, start_ts: iso(stop.start), end_ts: iso(stop.end), motivo, notas: stopTag(shift.id),
      })));
      created++;
    }
    if (!created) return NextResponse.json({ ok: false, error: skipped[0].reason, skipped }, { status: 409 });

    const added = await addWindows(db, insert);
    try {
      await removeWindows(db, orgId, replaced);
    } catch (e) {
      await removeWindows(db, orgId, added);
      throw e;
    }
    return NextResponse.json({ ok: true, created, skipped });
  } catch (err: any) {
    console.error("POST /api/shifts/calendar/stops error", err);
    return fail(500, "No se ha podido guardar el paro programado.");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const access = await requireOrgManager();
    if (access.ok === false) return access.response;
    const orgId = access.orgId;
    const body = await req.json().catch(() => null);
    if (!body?.shift_id || !body.start_ts || !body.end_ts || !body.motivo) return fail(400, "Faltan datos del paro.");

    const db = getAdmin();
    const shifts = await loadShifts(db, orgId, String(body.shift_id), body.following === true);
    if (!shifts.length) return fail(404, "Turno no encontrado.");
    if (Date.parse(shifts[0].ends_at) <= Date.now()) return fail(409, "El turno ya ha terminado.");

    // En los siguientes se busca el mismo motivo a la misma hora de reloj.
    const clock = (ts: string, zone: string) =>
      new Intl.DateTimeFormat("es-ES", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ts));
    const from = clock(body.start_ts, shifts[0].zone);
    const to = clock(body.end_ts, shifts[0].zone);

    const windows = await loadWindows(db, orgId, shifts);
    const insert: object[] = [];
    const remove: string[] = [];
    let deleted = 0;
    for (const shift of shifts) {
      const own = windows.filter((w) => w.notas === stopTag(shift.id));
      const gone = own.filter((w) => w.motivo === body.motivo && w.motivo !== PLANNED_PRODUCTION
        && clock(w.start_ts, shift.zone) === from && clock(w.end_ts, shift.zone) === to);
      if (!gone.length) continue;
      const lineIds = new Set(gone.map((w) => w.line_id));
      remove.push(...gone.map((w) => w.id));
      for (const lineId of lineIds) {
        const mine = own.filter((w) => w.line_id === lineId);
        remove.push(...mine.filter((w) => w.motivo === PLANNED_PRODUCTION).map((w) => w.id));
        insert.push(...productionRows(orgId, shift, lineId,
          mine.filter((w) => w.motivo !== PLANNED_PRODUCTION && !gone.includes(w)).map(spanOf)));
      }
      deleted++;
    }
    if (!deleted) return fail(404, "Paro programado no encontrado.");
    const added = await addWindows(db, insert);
    try {
      await removeWindows(db, orgId, remove);
    } catch (e) {
      await removeWindows(db, orgId, added);
      throw e;
    }
    return NextResponse.json({ ok: true, deleted });
  } catch (err: any) {
    console.error("DELETE /api/shifts/calendar/stops error", err);
    return fail(500, "No se ha podido quitar el paro programado.");
  }
}
