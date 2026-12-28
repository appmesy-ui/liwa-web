// app/api/shifts/calendar/instances/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireOrgManager } from "@/lib/auth/org-access";
import { createClient } from "@supabase/supabase-js";
import { addCalendarDays, parseCalendarDate } from "@/lib/plant-time";
import { instantInterval, overlaps, repeatDates, shiftErrorMessage, templateInterval } from "@/lib/shifts";
import type { WallInterval } from "@/lib/shifts";
import { stopTag } from "@/lib/planned-stops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const PAGE = 1000;

function getAdmin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE ||
    process.env.SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error("Faltan variables de entorno de Supabase (SERVICE ROLE).");
  }

  return createClient(url, key, {
    auth: { persistSession: false },
  }).schema("liwa" as any) as any;
}

type CreatePayload = {
  mode: "create";
  plant_id: string;
  date: string; // YYYY-MM-DD
  template_id: string;
  scope: "plant" | "lines";
  line_ids?: string[];
  until?: string; // repetir hasta esta fecha, inclusive
  weekdays?: number[]; // lunes = 1 … domingo = 7
};

type EditPayload = {
  mode: "edit";
  instance_id: string;
  template_id: string;
};

type DeletePayload = {
  id: string;
  following?: boolean; // también los siguientes del mismo tipo
};

type Skipped = { date: string; reason: string };
type Booked = WallInterval & { id: string; template_id: string; shift_date: string; name: string };

const fail = (status: number, error: string) =>
  NextResponse.json({ ok: false, error }, { status });

async function loadTemplate(db: any, orgId: string, id: string) {
  const { data, error } = await db
    .from("shift_templates")
    .select("id, org_id, plant_id, name, starts_at, ends_at")
    .eq("id", id)
    .eq("org_id", orgId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Turnos ya creados alrededor de esas fechas: uno nocturno alcanza el día siguiente.
async function bookedShifts(db: any, orgId: string, plantId: string, zone: string, from: string, to: string) {
  const booked: Booked[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .from("shift_instances")
      .select("id, template_id, shift_date, starts_at, ends_at, shift_templates(name), shift_instance_lines(line_id)")
      .eq("org_id", orgId)
      .eq("plant_id", plantId)
      .gte("shift_date", addCalendarDays(from, -1))
      .lte("shift_date", addCalendarDays(to, 1))
      .order("id")
      .range(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      const lineIds = (row.shift_instance_lines ?? []).map((l: any) => l.line_id as string);
      booked.push({
        id: row.id,
        template_id: row.template_id,
        shift_date: row.shift_date,
        name: row.shift_templates?.name ?? "otro turno",
        ...instantInterval(row.starts_at, row.ends_at, zone, lineIds),
      });
    }
    if ((data ?? []).length < PAGE) return booked;
  }
}

async function createShifts(db: any, orgId: string, body: CreatePayload) {
  const { plant_id, date, template_id, scope, line_ids, until, weekdays } = body;
  if (!plant_id || !date || !template_id || !["plant", "lines"].includes(scope)) {
    return fail(400, "Faltan datos para crear turno.");
  }

  let dates: string[];
  try {
    dates = until ? repeatDates(date, until, weekdays ?? []) : [parseCalendarDate(date)];
  } catch (e: any) {
    return fail(400, e.message);
  }
  if (!dates.length) return fail(400, "No hay ningún día de esos en el periodo elegido.");

  const template = await loadTemplate(db, orgId, template_id);
  if (!template || template.plant_id !== plant_id) return fail(404, "Tipo de turno no encontrado en esta planta.");

  const { data: plant, error: pErr } = await db
    .from("plants")
    .select("id, timezone")
    .eq("id", plant_id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (pErr) throw pErr;
  if (!plant) return fail(404, "Planta no encontrada.");
  if (!plant.timezone) return fail(400, "Configura la zona horaria de la planta antes de crear turnos.");

  const lineIds = scope === "lines" && Array.isArray(line_ids) ? Array.from(new Set(line_ids)) : [];
  if (scope === "lines" && !lineIds.length) return fail(400, "Selecciona al menos una línea.");
  if (lineIds.length) {
    const { data: ownLines, error } = await db
      .from("lines")
      .select("id")
      .in("id", lineIds)
      .eq("org_id", orgId)
      .eq("plant_id", plant_id);
    if (error) throw error;
    if ((ownLines ?? []).length !== lineIds.length) return fail(400, "Alguna línea no pertenece a esta planta.");
  }

  const skipped: Skipped[] = [];
  const taken: Pick<Booked, keyof WallInterval | "template_id" | "shift_date" | "name">[] =
    await bookedShifts(db, orgId, plant_id, plant.timezone, dates[0], dates[dates.length - 1]);
  const free = dates.filter((day) => {
    if (taken.some((b) => b.template_id === template_id && b.shift_date === day)) {
      skipped.push({ date: day, reason: "Ese turno ya existe ese día." });
      return false;
    }
    const wanted = templateInterval(day, template.starts_at, template.ends_at, lineIds);
    const clash = taken.find((b) => overlaps(b, wanted));
    if (clash) {
      skipped.push({ date: day, reason: `Se pisa con el turno «${clash.name}».` });
      return false;
    }
    taken.push({ ...wanted, template_id, shift_date: day, name: template.name });
    return true;
  });

  const row = (day: string) => ({ org_id: orgId, plant_id, template_id, shift_date: day });
  const insert = (days: string[]) => db.from("shift_instances").insert(days.map(row)).select("id");
  let ids: string[] = [];
  if (free.length) {
    const all = await insert(free);
    if (!all.error) ids = all.data.map((r: any) => r.id);
    else if (free.length === 1) skipped.push({ date: free[0], reason: shiftErrorMessage(all.error) });
    else {
      // Un solo día no válido (cambio de hora) no debe impedir los demás.
      for (const day of free) {
        const one = await insert([day]);
        if (one.error) skipped.push({ date: day, reason: shiftErrorMessage(one.error) });
        else ids.push(one.data[0].id);
      }
    }
  }

  if (ids.length && lineIds.length) {
    const { error } = await db.from("shift_instance_lines").insert(
      ids.flatMap((id) => lineIds.map((line_id) => ({ shift_instance_id: id, line_id })))
    );
    if (error) {
      // Sin sus líneas serían turnos de toda la planta: se retiran.
      await db.from("shift_instances").delete().in("id", ids).eq("org_id", orgId);
      throw error;
    }
  }

  if (!ids.length) {
    return NextResponse.json(
      { ok: false, error: until ? "No se ha creado ningún turno: " + skipped[0].reason : skipped[0].reason, skipped },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true, instance_id: ids[0], created: ids.length, skipped });
}

async function editShift(db: any, orgId: string, body: EditPayload) {
  const { instance_id, template_id } = body;
  if (!instance_id || !template_id) return fail(400, "Faltan datos para editar turno.");

  const { data: shift, error: sErr } = await db
    .from("shift_instances")
    .select("id, plant_id, template_id, shift_date, plants(timezone), shift_instance_lines(line_id)")
    .eq("id", instance_id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (sErr) throw sErr;
  if (!shift) return fail(404, "Turno no encontrado.");

  const template = await loadTemplate(db, orgId, template_id);
  if (!template || template.plant_id !== shift.plant_id) return fail(404, "Tipo de turno no encontrado en esta planta.");

  if (shift.plants?.timezone) {
    const lineIds = (shift.shift_instance_lines ?? []).map((l: any) => l.line_id as string);
    const wanted = templateInterval(shift.shift_date, template.starts_at, template.ends_at, lineIds);
    const booked = await bookedShifts(db, orgId, shift.plant_id, shift.plants.timezone, shift.shift_date, shift.shift_date);
    const clash = booked.find((b) => b.id !== shift.id && overlaps(b, wanted));
    if (clash) return fail(409, `Se pisa con el turno «${clash.name}».`);
  }

  if (template_id !== shift.template_id) {
    const { data: stops, error: wErr } = await db
      .from("planned_windows").select("id").eq("org_id", orgId).eq("notas", stopTag(shift.id)).limit(1);
    if (wErr) throw wErr;
    if (stops?.length) return fail(409, "Este turno tiene paros programados: quítalos antes de cambiarlo.");
  }

  const { error } = await db
    .from("shift_instances")
    .update({ template_id })
    .eq("id", instance_id)
    .eq("org_id", orgId);
  if (error) return fail(409, shiftErrorMessage(error));
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  try {
    const access = await requireOrgManager();
    if (access.ok === false) return access.response;

    const body = (await req.json().catch(() => null)) as CreatePayload | EditPayload | null;
    if (!body || typeof body !== "object") return fail(400, "Body inválido.");
    if (body.mode === "create") return await createShifts(getAdmin(), access.orgId, body);
    if (body.mode === "edit") return await editShift(getAdmin(), access.orgId, body);
    return fail(400, "Modo no soportado.");
  } catch (err: any) {
    console.error("POST /api/shifts/calendar/instances error", err);
    return fail(500, shiftErrorMessage(err));
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const access = await requireOrgManager();
    if (access.ok === false) return access.response;
    const orgId = access.orgId;

    const db = getAdmin();
    const body = (await req.json().catch(() => null)) as DeletePayload | null;
    if (!body?.id) return fail(400, "Falta id de la instancia.");

    const { data: own, error: ownErr } = await db
      .from("shift_instances")
      .select("id, plant_id, template_id, shift_date")
      .eq("id", body.id)
      .eq("org_id", orgId)
      .maybeSingle();
    if (ownErr) throw ownErr;
    if (!own) return fail(404, "Turno no encontrado.");

    // Borrar un turno arrastra su producción en la base: solo se borran los vacíos.
    let query = db
      .from("shift_instances")
      .select("id, production(id), events(id)")
      .eq("org_id", orgId)
      .limit(1, { referencedTable: "production" })
      .limit(1, { referencedTable: "events" });
    query = body.following
      ? query
          .eq("plant_id", own.plant_id)
          .eq("template_id", own.template_id)
          .gte("shift_date", own.shift_date)
          .order("shift_date")
          .limit(PAGE)
      : query.eq("id", own.id);
    const { data: found, error: fErr } = await query;
    if (fErr) throw fErr;

    const empty = (found ?? [])
      .filter((s: any) => !s.production.length && !s.events.length)
      .map((s: any) => s.id as string);
    const kept = (found ?? []).length - empty.length;
    if (!empty.length) {
      return fail(409, "Este turno ya tiene producción o paros registrados: no se puede eliminar.");
    }

    for (let i = 0; i < empty.length; i += 100) {
      const { error } = await db
        .from("shift_instances")
        .delete()
        .in("id", empty.slice(i, i + 100))
        .eq("org_id", orgId);
      if (error) throw error;
      // Sus paros programados no tienen sentido sin el turno.
      const { error: wErr } = await db
        .from("planned_windows")
        .delete()
        .in("notas", empty.slice(i, i + 100).map(stopTag))
        .eq("org_id", orgId);
      if (wErr) throw wErr;
    }
    return NextResponse.json({ ok: true, deleted: empty.length, kept });
  } catch (err: any) {
    console.error("DELETE /api/shifts/calendar/instances error", err);
    return fail(500, shiftErrorMessage(err));
  }
}
