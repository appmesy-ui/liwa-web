// app/api/production-detail/route.ts
// Ritmo, rechazos e indicadores del rango por máquina, por tramo y por turno. Con ?line, solo esa línea.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireOrg } from "@/lib/auth/org-access";
import { byLinePlace } from "@/lib/line-output";
import { loadOpenShifts } from "@/lib/open-shifts";
import { binCount, binProduction, binShifts, isLong, ratios, weigh } from "@/lib/production-detail";
import type { MachineDetail, ProductionRow, Shift, ShiftDetail, ShiftMachineRow } from "@/lib/production-detail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const PAGE = 1000;
const SLICES = 6;

type MachineRow = {
  id: string;
  line_id: string | null;
  plant_id: string | null;
  code: string | null;
  name: string | null;
  is_active: boolean | null;
  is_line_output: boolean;
  line_position: number | null;
};

async function allRows<T>(query: (from: number, to: number) => any): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await query(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

export async function GET(req: NextRequest) {
  try {
    const p = new URL(req.url).searchParams;
    const access = await requireOrg(p.get("org_id"));
    if (access.ok === false) return access.response;
    const orgId = access.orgId;

    const now = Date.now();
    const end = p.get("to") ? Date.parse(p.get("to")!) : now;
    const start = p.get("from") ? Date.parse(p.get("from")!) : end - 24 * 3600 * 1000;
    if (!(start < end)) return NextResponse.json({ ok: false, error: "Rango de fechas inválido." }, { status: 400 });
    const range = { start, end };
    const from = new Date(start).toISOString();
    const to = new Date(end).toISOString();
    const seconds = (end - start) / 1000;
    const bins = binCount(seconds);

    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false },
    }).schema("liwa" as any) as any;

    const [lineRes, plantRes, machineRows, shiftRows] = await Promise.all([
      db.from("lines").select("id, code, name").eq("org_id", orgId).order("code"),
      db.from("plants").select("timezone").eq("org_id", orgId).order("created_at").limit(1),
      allRows<MachineRow>((a, b) => db.from("machines")
        .select("id, line_id, plant_id, code, name, is_active, is_line_output, line_position")
        .eq("org_id", orgId).order("id").range(a, b)),
      allRows<Shift>((a, b) => db.from("v_shift_instances_resolved")
        .select("shift_instance_id, template_name, starts_at, ends_at")
        .eq("org_id", orgId).lt("starts_at", to).gt("ends_at", from)
        .order("starts_at").order("shift_instance_id").range(a, b)),
    ]);
    if (lineRes.error || plantRes.error) throw lineRes.error ?? plantRes.error;

    const line = p.get("line")?.trim().toUpperCase();
    const lines = ((lineRes.data ?? []) as { id: string; code: string; name: string | null }[])
      .filter((l) => !line || l.code?.toUpperCase() === line);
    const codes = new Map(lines.map((l) => [l.id, l.code]));
    const machines = machineRows.filter((m) => (line ? codes.has(m.line_id ?? "") : true));
    const known = new Set(machines.map((m) => m.id));
    const shifts = new Map(shiftRows.map((s) => [s.shift_instance_id, s]));

    // Los identificadores van en la dirección de la consulta: de cien en cien
    const ids = [...shifts.keys()];
    const chunks = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
    const [base, open] = await Promise.all([
      Promise.all(chunks.map((some) => allRows<ShiftMachineRow>((a, b) => db.from("v_oee_by_shift")
        .select("shift_instance_id, line_id, machine_id, good_units, scrap_units, planned_time_s, run_time_s, ideal_cycle_s, availability, performance, quality")
        .eq("org_id", orgId).in("shift_instance_id", some)
        .order("shift_instance_id").order("machine_id").range(a, b)))),
      loadOpenShifts(db, orgId, shiftRows, now),
    ]);
    const rows = base.flat().filter((r) => known.has(r.machine_id ?? ""));
    const weighted = weigh(rows, shifts, range, open);

    // En un día se lee la producción; en rangos largos basta lo sumado por turno
    const production = new Map<string, ProductionRow[]>();
    if (!isLong(seconds)) {
      const step = (end - start) / SLICES;
      await Promise.all(machines.filter((m) => rows.some((r) => r.machine_id === m.id)).map(async (m) => {
        const parts = await Promise.all(Array.from({ length: SLICES }, (_, i) => allRows<ProductionRow>((a, b) => {
          let q = db.from("production").select("ts_start, good_units, scrap_units, run_time_s, ideal_cycle_s")
            .eq("org_id", orgId).eq("machine_id", m.id)
            .gte("ts_start", new Date(start + i * step).toISOString())
            .lt("ts_start", new Date(start + (i + 1) * step).toISOString());
          if (m.plant_id) q = q.eq("plant_id", m.plant_id);
          return q.order("ts_start").order("ts_end").range(a, b);
        })));
        production.set(m.id, parts.flat());
      }));
    }

    const lineOf = (m: MachineRow) => codes.get(m.line_id ?? "") ?? "";
    const machinesOut: MachineDetail[] = machines
      .map((m) => ({ m, own: rows.filter((r) => r.machine_id === m.id) }))
      .filter(({ m, own }) => m.is_active || own.length)
      .sort(({ m: a }, { m: b }) =>
        Number(!lineOf(a)) - Number(!lineOf(b)) || lineOf(a).localeCompare(lineOf(b)) ||
        byLinePlace({ ...a, is_output: a.is_line_output }, { ...b, is_output: b.is_line_output }))
      .map(({ m, own }) => {
        // La velocidad nominal vigente es la del último turno con datos
        const last = [...own].filter((r) => Number(r.ideal_cycle_s) > 0)
          .sort((a, b) => shifts.get(b.shift_instance_id)!.starts_at.localeCompare(shifts.get(a.shift_instance_id)!.starts_at))[0];
        const cycle = last ? Number(last.ideal_cycle_s) : null;
        return {
          id: m.id, code: m.code ?? m.name ?? "—", name: m.name ?? m.code ?? "—", line_code: lineOf(m) || null,
          nominal: cycle ? 60 / cycle : null,
          ...ratios(weighted.filter((w) => w.row.machine_id === m.id)),
          bins: isLong(seconds) ? binShifts(own, shifts, range, bins) : binProduction(production.get(m.id) ?? [], range, bins, cycle),
        };
      });

    const shiftsOut: ShiftDetail[] = shiftRows.flatMap((s) => {
      const own = weighted.filter((w) => w.row.shift_instance_id === s.shift_instance_id);
      if (!own.length) return [];
      const { performance, quality } = ratios(own);
      return [{
        name: s.template_name, starts_at: s.starts_at, ends_at: s.ends_at,
        open: Date.parse(s.starts_at) <= now && Date.parse(s.ends_at) > now,
        weight: own.reduce((sum, w) => sum + w.weight, 0), performance, quality,
      }];
    });

    return NextResponse.json({
      ok: true, from, to, timezone: plantRes.data?.[0]?.timezone ?? null, bins,
      lines: lines.map(({ code, name }) => ({ code, name })), machines: machinesOut, shifts: shiftsOut,
    });
  } catch (err: any) {
    console.error("GET /api/production-detail error", err);
    return NextResponse.json({ ok: false, error: "No se ha podido leer la producción." }, { status: 500 });
  }
}
