// app/settings/page.tsx
"use client";

import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { formatPlantClock, formatPlantDateTime, formatCalendarDate, plantCalendarDate, requirePlantTimezone } from "@/lib/plant-time";
import { byLinePlace } from "@/lib/line-output";
import ShiftStops from "./ShiftStops";
import TabletCauses from "./TabletCauses";

/* ==== Tipos ==== */
type Plant = {
  id: string;
  org_id: string | null;
  name: string;
  timezone?: string | null;
};

type Line = {
  id: string;
  org_id: string | null;
  plant_id: string | null;
  code: string;
  name: string;
  is_active: boolean | null;
  created_at?: string | null;
  plant_name?: string | null;
};

type Machine = {
  id: string;
  org_id: string | null;
  line_id: string | null;
  code: string;
  name: string;
  ideal_cycle_s: number | null;
  is_active: boolean | null;
  is_line_output: boolean;
  line_position: number | null;
  created_at?: string | null;
  line_name?: string | null;
};

const place = (m: Machine) => ({ code: m.code, line_position: m.line_position, is_output: m.is_line_output });

/* === Turnos / calendario === */
type ShiftTemplate = {
  id: string;
  org_id: string;
  code: string;
  name: string;
  startHHmm: string; // "06:00"
  durationMin: number; // 480
  tz: string; // "local" (solo UI)
  overnight: boolean; // true si cruza medianoche
};

const TABS = [
  { key: "lines", label: "Líneas" },
  { key: "machines", label: "Máquinas" },
  { key: "shifts", label: "Turnos" },
  { key: "calendar", label: "Calendario" },
  { key: "taxonomy", label: "Taxonomía" },
];

/* ==== Utils ==== */
function friendlyPgError(e: any): string {
  const msg = String(e?.message ?? e ?? "").toLowerCase();
  if (msg.includes("liwa_lines_plant_code_unq"))
    return "Ya existe una línea con ese código en esta planta.";
  if (msg.includes("liwa_lines_plant_name_unq"))
    return "Ya existe una línea con ese nombre en esta planta.";
  if (msg.includes("liwa_machines_line_code_unq"))
    return "Ya existe una máquina con ese código en esta línea.";
  if (msg.includes("liwa_machines_line_name_unq"))
    return "Ya existe una máquina con ese nombre en esta línea.";
  if (msg.includes("machines_ideal_cycle_positive"))
    return "El ciclo ideal debe ser mayor que 0.";
  if (msg.includes("shift_templates"))
    return msg.includes("duplicate key value")
      ? "Ya existe un turno con ese nombre en esta planta."
      : e?.message;
  if (msg.includes("duplicate key value"))
    return "Ya existe un registro con esos datos.";
  return e?.message ?? "Ocurrió un error.";
}

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? (crypto as any).randomUUID()
    : `id_${Date.now()}_${Math.random().toString(16).slice(2)}`;

/* ==== Local helpers fechas ==== */
function ymOf(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    "0"
  )}`;
}
function isoDay(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(
    2,
    "0"
  )}`;
}
function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function endOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}
function addMonths(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}
function validHHmm(s: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

/* ==== Página principal ==== */
export default function SettingsPage() {
  const supabase = createClientComponentClient();
  const router = useRouter();
  const search = useSearchParams();
  const activeTab = search.get("tab") ?? "lines";

  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setHasSession(Boolean(data?.session));
      setChecking(false);
    })();
    return () => {
      mounted = false;
    };
  }, [supabase]);

  function setTab(t: string) {
    const q = new URLSearchParams(search.toString());
    q.set("tab", t);
    router.push(`/settings?${q.toString()}`);
  }

  if (checking) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="animate-pulse text-slate-400">Cargando…</div>
      </div>
    );
  }

  if (!hasSession) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <h1 className="text-2xl font-semibold mb-2">
          Configuración de Planta
        </h1>
        <p className="text-sm text-slate-400 mb-6">
          Necesitas iniciar sesión para acceder a la configuración.
        </p>
        <Link
          href="/signin?next=/settings"
          className="inline-flex items-center rounded-md bg-sky-600 px-4 py-2 text-sm text-white hover:bg-sky-500"
        >
          Iniciar sesión
        </Link>
      </div>
    );
  }

  return (
    <div className="liwa-page p-6 max-w-7xl mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Configuración de Planta</h1>
        <p className="text-sm text-slate-400">
          Estructura operativa, turnos y clasificación de paros.
        </p>
      </header>

      <div className="mb-4 flex flex-wrap gap-2">
        <Link
          href="/settings/admin-users"
          className="inline-flex items-center rounded-md border border-slate-700 px-3 py-2 text-sm hover:bg-slate-900"
        >
          Administración de usuarios →
        </Link>
      </div>

      <nav className="liwa-panel mb-5 flex flex-wrap gap-1 p-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={[
              "rounded-xl px-4 py-2.5 text-sm transition",
              activeTab === t.key
                ? "bg-cyan-400/15 text-cyan-100 ring-1 ring-inset ring-cyan-300/35 shadow-[0_8px_24px_-14px_rgba(34,211,238,.8)]"
                : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200",
            ].join(" ")}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <section className="mt-4">
        {activeTab === "lines" && <LinesTab parentClient={supabase} />}
        {activeTab === "machines" && <MachinesTab parentClient={supabase} />}
        {activeTab === "shifts" && <ShiftsTab parentClient={supabase} />}
        {activeTab === "calendar" && (
          <CalendarTab parentClient={supabase} />
        )}
        {activeTab === "taxonomy" && <TaxonomyTab parentClient={supabase} />}
      </section>
    </div>
  );
}

/* =================== LÍNEAS =================== */
function LinesTab({
  parentClient,
}: {
  parentClient: ReturnType<typeof createClientComponentClient>;
}) {
  const supabase = parentClient;
  const sb = supabase as any;

  const [rows, setRows] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [orgId, setOrgId] = useState<string | null>(null);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [plantsErr, setPlantsErr] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [newPlantId, setNewPlantId] = useState<string>("");
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [createErr, setCreateErr] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editLine, setEditLine] = useState<Line | null>(null);
  const [editPlantId, setEditPlantId] = useState<string>("");
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editActive, setEditActive] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data: userRes } = await supabase.auth.getUser();
        const userId = userRes?.user?.id ?? null;
        if (!userId) {
          if (mounted) setOrgId(null);
          return;
        }
        const { data: memberships, error } = await sb
          .schema("liwa")
          .from("org_members")
          .select("org_id")
          .eq("user_id", userId)
          .eq("status", "active")
          .limit(1);
        if (error) throw error;
        if (mounted) setOrgId(memberships?.[0]?.org_id ?? null);
      } catch {
        if (mounted) setOrgId(null);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [supabase, sb]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!orgId) return;
      const { data, error } = await sb
        .schema("liwa")
        .from("plants")
        .select("id, org_id, name")
        .eq("org_id", orgId)
        .order("name");
      if (!mounted) return;
      if (error) {
        setPlantsErr(error.message);
        setPlants([]);
      } else {
        setPlants(data ?? []);
        if ((data ?? []).length === 1) setNewPlantId((data ?? [])[0].id);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [orgId, sb]);

  async function loadLines() {
    try {
      setLoading(true);
      setErr(null);
      const [{ data: lines, error: e1 }, { data: prows, error: e2 }] =
        await Promise.all([
          sb
            .schema("liwa")
            .from("lines")
            .select(
              "id, org_id, plant_id, code, name, is_active, created_at"
            )
            .order("name"),
          sb.schema("liwa").from("plants").select("id, name"),
        ]);
      if (e1) throw e1;
      if (e2) throw e2;
      const map = new Map((prows ?? []).map((p: any) => [p.id, p.name]));
      setRows(
        (lines ?? []).map((l: any) => ({
          ...l,
          plant_name: l.plant_id ? map.get(l.plant_id) ?? null : null,
        }))
      );
    } catch (e: any) {
      setErr(e?.message ?? "Error al cargar líneas");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    loadLines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(s) ||
        r.code.toLowerCase().includes(s) ||
        (r.plant_name ?? "").toLowerCase().includes(s)
    );
  }, [rows, q]);

  async function onCreateLine(e: React.FormEvent) {
    e.preventDefault();
    const { data: sessRes } = await supabase.auth.getSession();
    if (!sessRes?.session) {
      setCreateErr("No hay sesión activa.");
      return;
    }
    if (!orgId) {
      setCreateErr("No se pudo determinar tu organización.");
      return;
    }
    if (!newPlantId) {
      setCreateErr("Selecciona una planta.");
      return;
    }
    if (!newCode.trim() || !newName.trim()) {
      setCreateErr("Completa código y nombre.");
      return;
    }

    setCreateErr(null);
    setCreating(true);
    try {
      const { error } = await sb
        .schema("liwa")
        .from("lines")
        .insert({
          org_id: orgId,
          plant_id: newPlantId,
          code: newCode.trim(),
          name: newName.trim(),
          is_active: true,
        });
      if (error) throw error;
      setShowNew(false);
      setNewCode("");
      setNewName("");
      setNewPlantId(plants.length === 1 ? plants[0].id : "");
      await loadLines();
    } catch (e: any) {
      setCreateErr(friendlyPgError(e));
    } finally {
      setCreating(false);
    }
  }

  function openEdit(line: Line) {
    setEditLine(line);
    setEditPlantId(line.plant_id ?? "");
    setEditCode(line.code);
    setEditName(line.name);
    setEditActive(Boolean(line.is_active));
    setEditErr(null);
    setEditOpen(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editLine) return;
    if (!editPlantId) {
      setEditErr("Selecciona una planta.");
      return;
    }
    if (!editCode.trim() || !editName.trim()) {
      setEditErr("Completa código y nombre.");
      return;
    }
    setEditErr(null);
    setEditSaving(true);
    try {
      const { error } = await sb
        .schema("liwa")
        .from("lines")
        .update({
          plant_id: editPlantId,
          code: editCode.trim(),
          name: editName.trim(),
          is_active: editActive,
        })
        .eq("id", editLine.id);
      if (error) throw error;
      setEditOpen(false);
      setEditLine(null);
      await loadLines();
    } catch (e: any) {
      setEditErr(friendlyPgError(e));
    } finally {
      setEditSaving(false);
    }
  }

  async function toggleActive(line: Line) {
    try {
      await sb
        .schema("liwa")
        .from("lines")
        .update({ is_active: !line.is_active })
        .eq("id", line.id);
      await loadLines();
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-medium">Líneas</h2>
        <div className="flex items-center gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por código, nombre o planta…"
            className="px-3 py-2 text-sm rounded-md border border-slate-800 bg-slate-900"
          />
          <button
            onClick={() => setShowNew(true)}
            className="px-3 py-2 text-sm rounded-md border border-slate-700 hover:bg-slate-900"
          >
            Nueva línea
          </button>
        </div>
      </div>

      {showNew && (
        <Modal title="Crear nueva línea" onClose={() => setShowNew(false)}>
          <form onSubmit={onCreateLine} className="space-y-3">
            <Field label="Planta">
              {plantsErr ? (
                <div className="text-xs text-red-400">{plantsErr}</div>
              ) : plants.length <= 1 ? (
                <input
                  value={plants[0]?.name ?? "—"}
                  disabled
                  className="input"
                />
              ) : (
                <select
                  value={newPlantId}
                  onChange={(e) => setNewPlantId(e.target.value)}
                  className="input"
                >
                  <option value="">— Selecciona —</option>
                  {plants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Código">
              <input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="input"
                placeholder="Ej: L1"
              />
            </Field>
            <Field label="Nombre">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="input"
                placeholder="Ej: Línea 1"
              />
            </Field>
            {createErr && (
              <div className="text-xs text-red-400">{createErr}</div>
            )}
            <Actions onCancel={() => setShowNew(false)} saving={creating} />
          </form>
        </Modal>
      )}

      {editOpen && editLine && (
        <Modal
          title={`Editar línea ${editLine.code}`}
          onClose={() => setEditOpen(false)}
        >
          <form onSubmit={saveEdit} className="space-y-3">
            <Field label="Planta">
              {plants.length <= 1 ? (
                <input
                  value={plants[0]?.name ?? "—"}
                  disabled
                  className="input"
                />
              ) : (
                <select
                  value={editPlantId}
                  onChange={(e) => setEditPlantId(e.target.value)}
                  className="input"
                >
                  <option value="">— Selecciona —</option>
                  {plants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Código">
              <input
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
                className="input"
              />
            </Field>
            <Field label="Nombre">
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="input"
              />
            </Field>
            <div className="flex items-center gap-2">
              <input
                id="line-active"
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              <label htmlFor="line-active" className="text-sm text-slate-300">
                Activa
              </label>
            </div>
            {editErr && (
              <div className="text-xs text-red-400">{editErr}</div>
            )}
            <Actions onCancel={() => setEditOpen(false)} saving={editSaving} />
          </form>
        </Modal>
      )}

      {loading ? (
        <SkeletonTable />
      ) : err ? (
        <div className="text-sm text-red-400">{err}</div>
      ) : filtered.length === 0 ? (
        <EmptyState hint="No hay líneas." />
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400">
            <tr className="[&>th]:py-2 [&>th]:px-2">
              <th>Código</th>
              <th>Nombre</th>
              <th>Planta</th>
              <th>Activa</th>
              <th>Creada</th>
              <th className="text-right pr-2">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filtered.map((r) => (
              <tr key={r.id} className="[&>td]:py-2 [&>td]:px-2">
                <td className="font-mono">{r.code}</td>
                <td>{r.name}</td>
                <td>{r.plant_name ?? "—"}</td>
                <td>{r.is_active ? "Sí" : "No"}</td>
                <td>
                  {r.created_at
                    ? new Date(r.created_at).toLocaleString()
                    : "—"}
                </td>
                <td className="text-right">
                  <button className="link" onClick={() => openEdit(r)}>
                    Editar
                  </button>
                  <span className="mx-1 text-slate-600">/</span>
                  <button className="link" onClick={() => toggleActive(r)}>
                    {r.is_active ? "Desactivar" : "Activar"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* =================== MÁQUINAS =================== */
function MachinesTab({
  parentClient,
}: {
  parentClient: ReturnType<typeof createClientComponentClient>;
}) {
  const supabase = parentClient;
  const sb = supabase as any;

  const [rows, setRows] = useState<Machine[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [orgId, setOrgId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [linesErr, setLinesErr] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newLineId, setNewLineId] = useState<string>("");
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newCycle, setNewCycle] = useState<string>("60");
  const [newOutput, setNewOutput] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editMachine, setEditMachine] = useState<Machine | null>(null);
  const [editLineId, setEditLineId] = useState<string>("");
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editCycle, setEditCycle] = useState<string>("60");
  const [editOutput, setEditOutput] = useState(false);
  const [editActive, setEditActive] = useState(true);
  const [tabletMachine, setTabletMachine] = useState<Machine | null>(null);
  const [moving, setMoving] = useState(false);
  const [moveErr, setMoveErr] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data: userRes } = await supabase.auth.getUser();
        const userId = userRes?.user?.id ?? null;
        if (!userId) {
          if (mounted) setOrgId(null);
          return;
        }
        const { data: memberships, error } = await sb
          .schema("liwa")
          .from("org_members")
          .select("org_id")
          .eq("user_id", userId)
          .eq("status", "active")
          .limit(1);
        if (error) throw error;
        if (mounted) setOrgId(memberships?.[0]?.org_id ?? null);
      } catch {
        if (mounted) setOrgId(null);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [supabase, sb]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!orgId) return;
      setLinesErr(null);
      const { data, error } = await sb
        .schema("liwa")
        .from("lines")
        .select("id, name, code, org_id")
        .eq("org_id", orgId)
        .order("name");
      if (!mounted) return;
      if (error) {
        setLinesErr(error.message);
        setLines([]);
      } else {
        setLines(data ?? []);
        if ((data ?? []).length === 1) setNewLineId((data ?? [])[0].id);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [orgId, sb]);

  async function loadMachines(quiet = false) {
    try {
      if (!quiet) setLoading(true);
      setErr(null);
      const [{ data: machines, error: e1 }, { data: lrows, error: e2 }] =
        await Promise.all([
          sb
            .schema("liwa")
            .from("machines")
            .select(
              "id, org_id, line_id, code, name, ideal_cycle_s, is_active, is_line_output, line_position, created_at"
            )
            .order("name"),
          sb.schema("liwa").from("lines").select("id, name"),
        ]);
      if (e1) throw e1;
      if (e2) throw e2;
      const map = new Map((lrows ?? []).map((l: any) => [l.id, l.name]));
      setRows(
        (machines ?? [])
          .map((m: any) => ({
            ...m,
            line_name: m.line_id ? map.get(m.line_id) ?? null : null,
          }))
          .sort((a: Machine, b: Machine) =>
            Number(!a.line_id) - Number(!b.line_id) ||
            (a.line_name ?? "").localeCompare(b.line_name ?? "") ||
            (a.line_id ?? "").localeCompare(b.line_id ?? "") ||
            byLinePlace(place(a), place(b)))
      );
    } catch (e: any) {
      setErr(e?.message ?? "Error al cargar máquinas");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    loadMachines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(s) ||
        r.code.toLowerCase().includes(s) ||
        (r.line_name ?? "").toLowerCase().includes(s)
    );
  }, [rows, q]);

  async function onCreateMachine(e: React.FormEvent) {
    e.preventDefault();
    const { data: sessRes } = await supabase.auth.getSession();
    if (!sessRes?.session) {
      setCreateErr("No hay sesión activa.");
      return;
    }
    if (!orgId) {
      setCreateErr("No se pudo determinar tu organización.");
      return;
    }
    if (!newLineId) {
      setCreateErr("Selecciona una línea.");
      return;
    }
    if (!newCode.trim() || !newName.trim()) {
      setCreateErr("Completa código y nombre.");
      return;
    }
    const cycle = parseFloat(newCycle.replace(",", "."));
    if (!isFinite(cycle) || cycle <= 0) {
      setCreateErr("Ciclo ideal inválido (>0).");
      return;
    }

    setCreateErr(null);
    setCreating(true);
    try {
      const { error } = await sb
        .schema("liwa")
        .from("machines")
        .insert({
          org_id: orgId,
          line_id: newLineId,
          code: newCode.trim(),
          name: newName.trim(),
          ideal_cycle_s: cycle,
          is_active: true,
          is_line_output: newOutput,
        });
      if (error) throw error;
      setNewOpen(false);
      setNewCode("");
      setNewName("");
      setNewCycle("60");
      setNewOutput(false);
      setNewLineId(lines.length === 1 ? lines[0].id : "");
      await loadMachines();
    } catch (e: any) {
      setCreateErr(friendlyPgError(e));
    } finally {
      setCreating(false);
    }
  }

  function openEdit(m: Machine) {
    setEditMachine(m);
    setEditLineId(m.line_id ?? "");
    setEditCode(m.code);
    setEditName(m.name);
    setEditCycle(String(m.ideal_cycle_s ?? "60"));
    setEditOutput(m.is_line_output);
    setEditActive(Boolean(m.is_active));
    setEditErr(null);
    setEditOpen(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editMachine) return;
    if (!editLineId) {
      setEditErr("Selecciona una línea.");
      return;
    }
    if (!editCode.trim() || !editName.trim()) {
      setEditErr("Completa código y nombre.");
      return;
    }
    const cycle = parseFloat(editCycle.replace(",", "."));
    if (!isFinite(cycle) || cycle <= 0) {
      setEditErr("Ciclo ideal inválido (>0).");
      return;
    }

    setEditErr(null);
    setEditSaving(true);
    try {
      const { error } = await sb
        .schema("liwa")
        .from("machines")
        .update({
          line_id: editLineId,
          code: editCode.trim(),
          name: editName.trim(),
          ideal_cycle_s: cycle,
          is_active: editActive,
          is_line_output: editOutput,
          // En otra línea empieza sin puesto
          ...(editLineId !== editMachine.line_id && { line_position: null }),
        })
        .eq("id", editMachine.id);
      if (error) throw error;
      setEditOpen(false);
      setEditMachine(null);
      await loadMachines();
    } catch (e: any) {
      setEditErr(friendlyPgError(e));
    } finally {
      setEditSaving(false);
    }
  }

  /** Vecina con la que se cambiaría. La última máquina de la línea no se mueve de su sitio. */
  function neighbour(m: Machine, step: -1 | 1) {
    if (!m.line_id || m.is_line_output) return null;
    const other = rows[rows.indexOf(m) + step];
    return other?.line_id === m.line_id && !other.is_line_output ? other : null;
  }

  async function move(m: Machine, step: -1 | 1) {
    const other = neighbour(m, step);
    if (!other || moving) return;
    const line = rows.filter((r) => r.line_id === m.line_id);
    const i = line.indexOf(m);
    line[i] = other;
    line[i + step] = m;
    setMoving(true);
    setMoveErr(null);
    try {
      const saved = await Promise.all(
        line
          .map((r, k) => ({ r, position: k + 1 }))
          .filter(({ r, position }) => r.line_position !== position)
          .map(({ r, position }) =>
            sb.schema("liwa").from("machines").update({ line_position: position }).eq("id", r.id).select("id"))
      );
      for (const { data, error } of saved) {
        if (error) throw error;
        if (!data?.length) throw new Error("Tu usuario no puede cambiar el orden de las máquinas.");
      }
    } catch (e: any) {
      setMoveErr(friendlyPgError(e));
    }
    await loadMachines(true);
    setMoving(false);
  }

  async function toggleActive(m: Machine) {
    try {
      await sb
        .schema("liwa")
        .from("machines")
        .update({ is_active: !m.is_active })
        .eq("id", m.id);
      await loadMachines();
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-medium">Máquinas</h2>
        <div className="flex items-center gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por código, nombre o línea…"
            className="px-3 py-2 text-sm rounded-md border border-slate-800 bg-slate-900"
          />
          <button
            onClick={() => setNewOpen(true)}
            className="px-3 py-2 text-sm rounded-md border border-slate-700 hover:bg-slate-900"
          >
            Nueva máquina
          </button>
        </div>
      </div>

      {newOpen && (
        <Modal title="Crear nueva máquina" onClose={() => setNewOpen(false)}>
          <form onSubmit={onCreateMachine} className="space-y-3">
            <Field label="Línea">
              {linesErr ? (
                <div className="text-xs text-red-400">{linesErr}</div>
              ) : lines.length <= 1 ? (
                <input
                  value={lines[0]?.name ?? "—"}
                  disabled
                  className="input"
                />
              ) : (
                <select
                  value={newLineId}
                  onChange={(e) => setNewLineId(e.target.value)}
                  className="input"
                >
                  <option value="">— Selecciona —</option>
                  {lines.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Código">
              <input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="input"
                placeholder="Ej: M1"
              />
            </Field>
            <Field label="Nombre">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="input"
                placeholder="Ej: Robot 1"
              />
            </Field>
            <Field label="Ciclo ideal (seg/ud)">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0.001"
                value={newCycle}
                onChange={(e) => setNewCycle(e.target.value)}
                className="input"
                placeholder="Ej: 12.5"
              />
            </Field>
            <div className="flex items-start gap-2">
              <input
                id="m-output-new"
                type="checkbox"
                className="mt-1 !w-auto shrink-0"
                checked={newOutput}
                onChange={(e) => setNewOutput(e.target.checked)}
              />
              <label htmlFor="m-output-new" className="text-sm text-slate-300">
                Última máquina de la línea
                <span className="block text-xs text-slate-400">
                  Sus unidades buenas son las terminadas de la línea.
                </span>
              </label>
            </div>
            {createErr && (
              <div className="text-xs text-red-400">{createErr}</div>
            )}
            <Actions onCancel={() => setNewOpen(false)} saving={creating} />
          </form>
        </Modal>
      )}

      {editOpen && editMachine && (
        <Modal
          title={`Editar máquina ${editMachine.code}`}
          onClose={() => setEditOpen(false)}
        >
          <form onSubmit={saveEdit} className="space-y-3">
            <Field label="Línea (mover)">
              {lines.length <= 1 ? (
                <input
                  value={lines[0]?.name ?? "—"}
                  disabled
                  className="input"
                />
              ) : (
                <select
                  value={editLineId}
                  onChange={(e) => setEditLineId(e.target.value)}
                  className="input"
                >
                  <option value="">— Selecciona —</option>
                  {lines.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Código">
              <input
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
                className="input"
              />
            </Field>
            <Field label="Nombre">
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="input"
              />
            </Field>
            <Field label="Ciclo ideal (seg/ud)">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0.001"
                value={editCycle}
                onChange={(e) => setEditCycle(e.target.value)}
                className="input"
              />
            </Field>
            <div className="flex items-start gap-2">
              <input
                id="m-output"
                type="checkbox"
                className="mt-1 !w-auto shrink-0"
                checked={editOutput}
                onChange={(e) => setEditOutput(e.target.checked)}
              />
              <label htmlFor="m-output" className="text-sm text-slate-300">
                Última máquina de la línea
                <span className="block text-xs text-slate-400">
                  Sus unidades buenas son las terminadas de la línea.
                </span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="m-active"
                type="checkbox"
                className="!w-auto shrink-0"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              <label htmlFor="m-active" className="text-sm text-slate-300">
                Activa
              </label>
            </div>
            {editErr && (
              <div className="text-xs text-red-400">{editErr}</div>
            )}
            <Actions onCancel={() => setEditOpen(false)} saving={editSaving} />
          </form>
        </Modal>
      )}

      {tabletMachine && (
        <Modal title={`Tablet de ${tabletMachine.name}`} onClose={() => setTabletMachine(null)}>
          <TabletCauses machineId={tabletMachine.id} onClose={() => setTabletMachine(null)} />
        </Modal>
      )}

      {loading ? (
        <SkeletonTable />
      ) : err ? (
        <div className="text-sm text-red-400">{err}</div>
      ) : filtered.length === 0 ? (
        <EmptyState hint="No hay máquinas. Crea una para comenzar." />
      ) : (
        <>
        {moveErr && <div role="alert" className="text-sm text-red-400">{moveErr}</div>}
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400">
            <tr className="[&>th]:py-2 [&>th]:px-2">
              <th>Orden</th>
              <th>Código</th>
              <th>Nombre</th>
              <th>Línea</th>
              <th>Ciclo ideal (s/ud)</th>
              <th>Activa</th>
              <th>Creada</th>
              <th className="text-right pr-2">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filtered.map((r) => (
              <tr key={r.id} className="[&>td]:py-2 [&>td]:px-2">
                <td className="whitespace-nowrap">
                  {([[-1, "↑", "Subir"], [1, "↓", "Bajar"]] as const).map(([step, icon, label]) => (
                    <button
                      key={step}
                      type="button"
                      aria-label={`${label} ${r.name}`}
                      title={label}
                      disabled={moving || !neighbour(r, step)}
                      onClick={() => move(r, step)}
                      className="h-8 w-8 rounded-md text-base text-slate-300 hover:bg-slate-800 disabled:opacity-20 disabled:hover:bg-transparent"
                    >
                      {icon}
                    </button>
                  ))}
                </td>
                <td className="font-mono">{r.code}</td>
                <td>{r.name}</td>
                <td>
                  {r.line_name ?? "—"}
                  {r.is_line_output && (
                    <span className="ml-2 rounded-full border border-sky-400/40 bg-sky-400/10 px-2 py-0.5 text-[11px] text-sky-200">
                      Última
                    </span>
                  )}
                </td>
                <td>{r.ideal_cycle_s ?? "—"}</td>
                <td>{r.is_active ? "Sí" : "No"}</td>
                <td>
                  {r.created_at
                    ? new Date(r.created_at).toLocaleString()
                    : "—"}
                </td>
                <td className="text-right">
                  <button className="link" onClick={() => openEdit(r)}>
                    Editar
                  </button>
                  <span className="mx-1 text-slate-600">/</span>
                  <button className="link" onClick={() => setTabletMachine(r)}>
                    Tablet
                  </button>
                  <span className="mx-1 text-slate-600">/</span>
                  <button className="link" onClick={() => toggleActive(r)}>
                    {r.is_active ? "Desactivar" : "Activar"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </>
      )}
    </div>
  );
}

/* =================== TURNOS (plantillas + asignar líneas HOY) =================== */
function ShiftsTab({
  parentClient,
}: {
  parentClient: ReturnType<typeof createClientComponentClient>;
}) {
  const supabase = parentClient;
  const sb = supabase as any;

  const [orgId, setOrgId] = useState<string | null>(null);

  // Plantillas de turno (UI)
  const [templates, setTemplates] = useState<(ShiftTemplate & { plantId: string })[]>([]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [q, setQ] = useState("");

  // Carga inicial desde BD
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  // Nueva plantilla
  const [newOpen, setNewOpen] = useState(false);
  const [newErr, setNewErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [nCode, setNCode] = useState("");
  const [nName, setNName] = useState("");
  const [nStart, setNStart] = useState("06:00");
  const [nDur, setNDur] = useState("480");
  const [nPlantId, setNPlantId] = useState("");

  // Editar plantilla
  const [editOpen, setEditOpen] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [eId, setEId] = useState<string>("");
  const [eCode, setECode] = useState("");
  const [eName, setEName] = useState("");
  const [eStart, setEStart] = useState("06:00");
  const [eDur, setEDur] = useState("480");

  function computeStartEnd(hhmm: string, durationMinutes: number) {
    const [hStr, mStr] = hhmm.split(":");
    const h = Number(hStr);
    const m = Number(mStr);
    const startMinutes = h * 60 + m;

    let dur = Math.floor(durationMinutes);
    if (!isFinite(dur) || dur < 1) dur = 1;
    if (dur > 1439) dur = 1439;

    let endMinutes = startMinutes + dur;
    if (endMinutes >= 24 * 60) {
      endMinutes -= 24 * 60;
    }

    const endH = Math.floor(endMinutes / 60);
    const endM = endMinutes % 60;

    const starts_at = `${h.toString().padStart(2, "0")}:${m
      .toString()
      .padStart(2, "0")}:00`;
    const ends_at = `${endH.toString().padStart(2, "0")}:${endM
      .toString()
      .padStart(2, "0")}:00`;

    const overnight = endMinutes <= startMinutes;

    return { starts_at, ends_at, durationMinutes: dur, overnight };
  }

  function computeDurationFromTimes(starts_at: string, ends_at: string) {
    const [sh, sm] = starts_at.split(":").map((x) => Number(x));
    const [eh, em] = ends_at.split(":").map((x) => Number(x));

    const startTotal = sh * 60 + sm;
    const endTotal = eh * 60 + em;

    let diff = endTotal - startTotal;
    if (diff <= 0) diff += 24 * 60;

    const overnight = endTotal <= startTotal;
    const startHHmm = `${sh.toString().padStart(2, "0")}:${sm
      .toString()
      .padStart(2, "0")}`;

    return { durationMin: diff, overnight, startHHmm };
  }

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data: userRes } = await supabase.auth.getUser();
        const userId = userRes?.user?.id ?? null;
        if (!userId) {
          if (mounted) {
            setOrgId(null);
            setTemplates([]);
            setLoadingTemplates(false);
          }
          return;
        }

        const { data: memberships, error } = await sb
          .schema("liwa")
          .from("org_members")
          .select("org_id")
          .eq("user_id", userId)
          .eq("status", "active")
          .limit(1);

        if (error) throw error;
        const oid = memberships?.[0]?.org_id ?? null;

        if (!mounted) return;
        setOrgId(oid);

        if (oid) {
          const { data: prows, error: pErr } = await sb
            .schema("liwa")
            .from("plants")
            .select("id, name")
            .eq("org_id", oid)
            .order("name");
          if (pErr) throw pErr;
          if (!mounted) return;
          setPlants(prows ?? []);
          if ((prows ?? []).length === 1) setNPlantId(prows[0].id);
          await loadTemplatesFromDb(oid);
        } else {
          setTemplates([]);
          setLoadingTemplates(false);
        }
      } catch (e: any) {
        if (!mounted) return;
        setOrgId(null);
        setTemplates([]);
        setLoadErr(e?.message ?? "No se pudieron cargar las plantillas.");
        setLoadingTemplates(false);
      }
    })();

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, sb]);

  async function loadTemplatesFromDb(oid: string) {
    try {
      setLoadingTemplates(true);
      setLoadErr(null);

      const { data, error } = await sb
        .schema("liwa")
        .from("shift_templates")
        .select(
          "id, org_id, plant_id, code, name, starts_at, ends_at, is_active, created_at"
        )
        .eq("org_id", oid)
        .eq("is_active", true)
        .order("starts_at", { ascending: true });

      if (error) throw error;

      const mapped =
        (data ?? []).map((t: any) => {
          const starts_at: string = t.starts_at;
          const ends_at: string = t.ends_at;
          const { durationMin, overnight, startHHmm } =
            computeDurationFromTimes(starts_at, ends_at);
          return {
            id: t.id as string,
            org_id: t.org_id as string,
            plantId: t.plant_id as string,
            code: t.code ?? "",
            name: t.name ?? "",
            startHHmm,
            durationMin,
            tz: "local" as const,
            overnight,
          };
        }) ?? [];

      setTemplates(mapped);
    } catch (e: any) {
      setTemplates([]);
      setLoadErr(e?.message ?? "Error al cargar las plantillas de turno.");
    } finally {
      setLoadingTemplates(false);
    }
  }

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return templates;
    return templates.filter(
      (t) =>
        t.code.toLowerCase().includes(s) ||
        t.name.toLowerCase().includes(s) ||
        t.startHHmm.includes(s)
    );
  }, [templates, q]);

  function openEdit(t: ShiftTemplate) {
    setEId(t.id);
    setECode(t.code);
    setEName(t.name);
    setEStart(t.startHHmm);
    setEDur(String(t.durationMin));
    setEditErr(null);
    setEditOpen(true);
  }

  async function createTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId) {
      setNewErr("No se pudo determinar tu organización.");
      return;
    }

    if (!nPlantId) {
      setNewErr("Selecciona una planta.");
      return;
    }

    const dur = Number(nDur);

    if (!nCode.trim() || !nName.trim()) {
      setNewErr("Completa código y nombre.");
      return;
    }
    if (!validHHmm(nStart)) {
      setNewErr("Hora inválida (HH:mm).");
      return;
    }
    if (!isFinite(dur) || dur < 1 || dur > 1439) {
      setNewErr("Duración inválida (1–1439 min).");
      return;
    }
    if (
      templates.some(
        (t) =>
          t.plantId === nPlantId &&
          t.code.toLowerCase() === nCode.trim().toLowerCase()
      )
    ) {
      setNewErr("Código duplicado.");
      return;
    }

    const { starts_at, ends_at, durationMinutes } = computeStartEnd(
      nStart,
      dur
    );

    setNewErr(null);
    setCreating(true);
    try {
      const table = () => sb.schema("liwa").from("shift_templates");
      const values = { code: nCode.trim(), name: nName.trim(), starts_at, ends_at, is_active: true };

      // El nombre es único por planta también entre los eliminados: si existe, se recupera.
      const { data: revived, error: rErr } = await table()
        .update(values)
        .eq("org_id", orgId)
        .eq("plant_id", nPlantId)
        .eq("name", values.name)
        .eq("is_active", false)
        .select("id");
      if (rErr) throw rErr;
      if (!revived?.length) {
        const { error } = await table().insert({ org_id: orgId, plant_id: nPlantId, ...values });
        if (error) throw error;
      }

      setNewOpen(false);
      setNCode("");
      setNName("");
      setNStart("06:00");
      setNDur(String(durationMinutes));

      await loadTemplatesFromDb(orgId);
    } catch (e: any) {
      setNewErr(friendlyPgError(e));
    } finally {
      setCreating(false);
    }
  }

  async function saveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!eId) return;
    if (!orgId) {
      setEditErr("No se pudo determinar tu organización.");
      return;
    }

    const dur = Number(eDur);

    if (!eCode.trim() || !eName.trim()) {
      setEditErr("Completa código y nombre.");
      return;
    }
    if (!validHHmm(eStart)) {
      setEditErr("Hora inválida (HH:mm).");
      return;
    }
    if (!isFinite(dur) || dur < 1 || dur > 1439) {
      setEditErr("Duración inválida (1–1439 min).");
      return;
    }
    if (
      templates.some(
        (t) =>
          t.id !== eId &&
          t.plantId === templates.find((x) => x.id === eId)?.plantId &&
          t.code.toLowerCase() === eCode.trim().toLowerCase()
      )
    ) {
      setEditErr("Código duplicado.");
      return;
    }

    const { starts_at, ends_at, durationMinutes } = computeStartEnd(
      eStart,
      dur
    );

    setEditErr(null);
    setSaving(true);
    try {
      const { error } = await sb
        .schema("liwa")
        .from("shift_templates")
        .update({
          code: eCode.trim(),
          name: eName.trim(),
          starts_at,
          ends_at,
        })
        .eq("id", eId)
        .eq("org_id", orgId);

      if (error) throw error;

      setEditOpen(false);
      setEDur(String(durationMinutes));
      await loadTemplatesFromDb(orgId);
    } catch (er: any) {
      setEditErr(friendlyPgError(er));
    } finally {
      setSaving(false);
    }
  }

  async function removeTemplate(id: string) {
    if (!orgId) return;
    setRemoveId(null);
    const { error } = await sb
      .schema("liwa")
      .from("shift_templates")
      .update({ is_active: false })
      .eq("id", id)
      .eq("org_id", orgId);
    if (error) setLoadErr(friendlyPgError(error));
    else await loadTemplatesFromDb(orgId);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex justify-between items-center">
          <h2 className="text-lg font-medium">Turnos (plantillas)</h2>
          <div className="flex items-center gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por código, nombre u hora…"
              className="px-3 py-2 text-sm rounded-md border border-slate-800 bg-slate-900"
            />
            <button
              onClick={() => setNewOpen(true)}
              className="px-3 py-2 text-sm rounded-md border border-slate-700 hover:bg-slate-900"
            >
              Nueva plantilla
            </button>
          </div>
        </div>

        {loadingTemplates ? (
          <SkeletonTable />
        ) : loadErr ? (
          <div className="text-sm text-red-400">{loadErr}</div>
        ) : templates.length === 0 ? (
          <EmptyState hint="Aún no hay plantillas de turno. Crea una para comenzar." />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-400">
              <tr className="[&>th]:py-2 [&>th]:px-2">
                <th>Código</th>
                <th>Nombre</th>
                <th>Inicio</th>
                <th>Duración (min)</th>
                <th>Cruza 00:00</th>
                <th className="text-right pr-2">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filtered.map((t) => (
                <tr key={t.id} className="[&>td]:py-2 [&>td]:px-2">
                  <td className="font-mono">{t.code}</td>
                  <td>{t.name}</td>
                  <td>{t.startHHmm}</td>
                  <td>{t.durationMin}</td>
                  <td>{t.overnight ? "Sí" : "No"}</td>
                  <td className="text-right">
                    {removeId === t.id ? (
                      <>
                        <span className="mr-2 text-slate-300">
                          ¿Eliminar? Los turnos ya creados se conservan.
                        </span>
                        <button
                          className="text-red-400 hover:text-red-300"
                          onClick={() => removeTemplate(t.id)}
                        >
                          Sí, eliminar
                        </button>
                        <span className="mx-1 text-slate-600">/</span>
                        <button className="link" onClick={() => setRemoveId(null)}>
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <button className="link" onClick={() => openEdit(t)}>
                          Editar
                        </button>
                        <span className="mx-1 text-slate-600">/</span>
                        <button className="link" onClick={() => setRemoveId(t.id)}>
                          Eliminar
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {newOpen && (
          <Modal
            title="Nueva plantilla de turno"
            onClose={() => setNewOpen(false)}
          >
            <form onSubmit={createTemplate} className="space-y-3">
              {plants.length > 1 && (
                <Field label="Planta">
                  <select
                    value={nPlantId}
                    onChange={(e) => setNPlantId(e.target.value)}
                    className="input"
                  >
                    <option value="">— Selecciona —</option>
                    {plants.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Código">
                <input
                  value={nCode}
                  onChange={(e) => setNCode(e.target.value)}
                  className="input"
                  placeholder="Ej: M"
                />
              </Field>
              <Field label="Nombre">
                <input
                  value={nName}
                  onChange={(e) => setNName(e.target.value)}
                  className="input"
                  placeholder="Ej: Mañana"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Inicio (HH:mm)">
                  <input
                    value={nStart}
                    onChange={(e) => setNStart(e.target.value)}
                    className="input"
                    placeholder="06:00"
                  />
                </Field>
                <Field label="Duración (min)">
                  <input
                    type="number"
                    min={1}
                    max={1439}
                    step={1}
                    value={nDur}
                    onChange={(e) => setNDur(e.target.value)}
                    className="input"
                    placeholder="480"
                  />
                </Field>
              </div>
              <ShiftEnd start={nStart} duration={nDur} />
              {newErr && (
                <div className="text-xs text-red-400">{newErr}</div>
              )}
              <Actions onCancel={() => setNewOpen(false)} saving={creating} />
            </form>
          </Modal>
        )}

        {editOpen && (
          <Modal
            title="Editar plantilla de turno"
            onClose={() => setEditOpen(false)}
          >
            <form onSubmit={saveTemplate} className="space-y-3">
              <Field label="Código">
                <input
                  value={eCode}
                  onChange={(e) => setECode(e.target.value)}
                  className="input"
                />
              </Field>
              <Field label="Nombre">
                <input
                  value={eName}
                  onChange={(e) => setEName(e.target.value)}
                  className="input"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Inicio (HH:mm)">
                  <input
                    value={eStart}
                    onChange={(e) => setEStart(e.target.value)}
                    className="input"
                  />
                </Field>
                <Field label="Duración (min)">
                  <input
                    type="number"
                    min={1}
                    max={1439}
                    step={1}
                    value={eDur}
                    onChange={(e) => setEDur(e.target.value)}
                    className="input"
                  />
                </Field>
              </div>
              <ShiftEnd start={eStart} duration={eDur} />
              <p className="text-xs text-slate-400">
                Si cambias la hora, los turnos que ya están en el calendario conservan la suya.
              </p>
              {editErr && (
                <div className="text-xs text-red-400">{editErr}</div>
              )}
              <Actions onCancel={() => setEditOpen(false)} saving={saving} />
            </form>
          </Modal>
        )}
      </div>

      {/* Panel de asignación de líneas (BD) */}
      <AssignLinesPanel key={templates.map((t) => t.id).join()} />
    </div>
  );
}

function ShiftEnd({ start, duration }: { start: string; duration: string }) {
  const minutes = Number(duration);
  if (!validHHmm(start) || !(minutes >= 1 && minutes <= 1439)) return null;
  const [h, m] = start.split(":").map(Number);
  const end = h * 60 + m + Math.floor(minutes);
  const clock = `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
  return (
    <p className="text-xs text-slate-400">
      Termina a las {clock}
      {end >= 24 * 60 ? " del día siguiente" : ""}.
    </p>
  );
}

/** Panel para asignar líneas a una plantilla (usa endpoint /api/shifts/templates/[id]/lines) */
function AssignLinesPanel() {
  const supabase = createClientComponentClient() as any;
  const [templates, setTemplates] = useState<
    Array<{ id: string; name: string; plant_id: string }>
  >([]);
  const [lines, setLines] = useState<
    Array<{ id: string; code: string; name: string; plant_id: string }>
  >([]);
  const [assigned, setAssigned] = useState<Record<string, string[]>>({});
  const [templateId, setTemplateId] = useState<string>("");
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        setLoading(true);
        const [{ data: tpls, error: e1 }, { data: lns, error: e2 }, { data: links, error: e3 }] = await Promise.all([
          supabase
            .schema("liwa")
            .from("shift_templates")
            .select("id,name,plant_id")
            .eq("is_active", true)
            .order("created_at"),
          supabase
            .schema("liwa")
            .from("lines")
            .select("id,code,name,plant_id")
            .eq("is_active", true)
            .order("code"),
          supabase
            .schema("liwa")
            .from("shift_template_lines")
            .select("template_id,line_id"),
        ]);
        if (!mounted) return;
        if (e1 || e2 || e3) throw e1 || e2 || e3;
        const current: Record<string, string[]> = {};
        for (const l of links ?? []) (current[l.template_id] ??= []).push(l.line_id);
        setAssigned(current);
        setTemplates(tpls ?? []);
        setLines(lns ?? []);
        const first = tpls?.[0]?.id;
        if (first) {
          setTemplateId(first);
          setSelected(current[first] ?? []);
        }
      } catch (e: any) {
        setMsg(`Error cargando datos: ${e?.message || e}`);
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const plantId = templates.find((t) => t.id === templateId)?.plant_id;
  const plantLines = lines.filter((l) => l.plant_id === plantId);

  function choose(id: string) {
    setTemplateId(id);
    setSelected(assigned[id] ?? []);
    setMsg("");
  }

  const toggle = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  async function save() {
    try {
      setMsg("Guardando…");
      const res = await fetch(`/api/shifts/templates/${templateId}/lines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineIds: selected.filter((id) => plantLines.some((l) => l.id === id)),
        }),
      });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || "Error guardando");
      const a = j.result?.[0]?.added_cnt ?? 0;
      const r = j.result?.[0]?.removed_cnt ?? 0;
      setAssigned((prev) => ({ ...prev, [templateId]: selected }));
      setMsg(`Guardado. Líneas añadidas: ${a}, quitadas: ${r}.`);
    } catch (e: any) {
      setMsg(`Error: ${e.message || e}`);
    }
  }

  return (
    <div className="rounded-2xl border border-neutral-800 p-4 space-y-4">
      <div className="text-sm font-semibold">
        Líneas habituales de cada turno
      </div>
      <p className="text-xs opacity-70">
        Es lo que el calendario propone al crear el turno. No cambia los turnos ya creados.
      </p>
      {loading ? (
        <div className="text-sm opacity-70">Cargando…</div>
      ) : (
        <>
          <label className="text-xs opacity-70">Plantilla</label>
          <select
            className="w-full rounded-lg border border-neutral-700 bg-transparent p-2"
            value={templateId}
            onChange={(e) => choose(e.target.value)}
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <div className="text-xs opacity-70">Líneas</div>
          <div className="grid grid-cols-2 gap-2">
            {plantLines.map((l) => (
              <label
                key={l.id}
                className="flex items-center gap-2 rounded-lg border border-neutral-800 p-2"
              >
                <input
                  type="checkbox"
                  className="!w-auto"
                  checked={selected.includes(l.id)}
                  onChange={() => toggle(l.id)}
                />
                <span className="text-sm">
                  {l.code} · {l.name}
                </span>
              </label>
            ))}
          </div>

          <button
            onClick={save}
            disabled={!templateId}
            className="rounded-xl border border-emerald-600 px-3 py-2 text-sm hover:bg-emerald-600/10 disabled:opacity-50"
          >
            Guardar líneas
          </button>

          <div className="text-xs opacity-70">{msg}</div>
        </>
      )}
    </div>
  );
}

/* =================== CALENDARIO (BD - editable) =================== */
function CalendarTab({
  parentClient,
}: {
  parentClient: ReturnType<typeof createClientComponentClient>;
}) {
  const supabase = parentClient;
  const sb = supabase as any;

  type CalendarInstance = {
    id: string;
    template_id: string | null;
    template_code: string | null;
    template_name: string | null;
    starts_at: string;
    ends_at: string;
    timezone: string | null;
    time_basis: string;
    line_count: number;
  };

  type CalendarDay = {
    date: string; // YYYY-MM-DD
    instances: CalendarInstance[];
  };

  type LiteTemplate = {
    id: string;
    code: string;
    name: string;
  };

  type PlantLine = {
    id: string;
    code: string;
    name: string;
  };

  const [orgId, setOrgId] = useState<string | null>(null);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [plantId, setPlantId] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [timezoneInput, setTimezoneInput] = useState("");
  const [timezoneSaving, setTimezoneSaving] = useState(false);
  const [timezoneError, setTimezoneError] = useState<string | null>(null);
  const selectedPlant = plants.find((p) => p.id === plantId);
  const plantTimezone = selectedPlant?.timezone ?? null;

  const [month, setMonth] = useState<Date>(() => startOfMonth(new Date()));
  const [days, setDays] = useState<CalendarDay[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Datos para el modal (plantillas, líneas, etc.)
  const [templates, setTemplates] = useState<LiteTemplate[]>([]);
  const [lines, setLines] = useState<PlantLine[]>([]);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalMsg, setModalMsg] = useState<string>("");

  // Formulario "nuevo turno"
  const [newTemplateId, setNewTemplateId] = useState<string>("");
  const [modalScope, setModalScope] = useState<"plant" | "lines">("plant");
  const [modalLineIds, setModalLineIds] = useState<string[]>([]);

  // Repetición y confirmación de borrado
  const [templateLines, setTemplateLines] = useState<Record<string, string[]>>({});
  const [repeatOn, setRepeatOn] = useState(false);
  const [repeatUntil, setRepeatUntil] = useState("");
  const [repeatDays, setRepeatDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  // El resultado sale al final de la ventana: se lleva a la vista.
  const showMessage = useCallback((el: HTMLDivElement | null) => {
    el?.scrollIntoView({ block: "nearest" });
  }, []);

  // Edición de plantillas por instancia
  const [editTemplates, setEditTemplates] =
    useState<Record<string, string>>({});

  // 1) Obtener org_id y plantas
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data: userRes } = await supabase.auth.getUser();
        const userId = userRes?.user?.id ?? null;
        if (!userId) {
          if (mounted) {
            setOrgId(null);
            setPlants([]);
          }
          return;
        }

        const { data: memberships, error } = await sb
          .schema("liwa")
          .from("org_members")
          .select("org_id")
          .eq("user_id", userId)
          .eq("status", "active")
          .limit(1);
        if (error) throw error;

        const oid = memberships?.[0]?.org_id ?? null;
        if (!mounted) return;
        setOrgId(oid);

        if (oid) {
          const { data: prows, error: e2 } = await sb
            .schema("liwa")
            .from("plants")
            .select("id, name, timezone")
            .eq("org_id", oid)
            .order("name");
          if (e2) throw e2;
          setPlants(prows ?? []);
          if ((prows ?? []).length === 1) {
            setPlantId((prows ?? [])[0].id as string);
          }
        }
      } catch (e: any) {
        if (!mounted) return;
        setErr(e?.message ?? "No se pudieron cargar plantas.");
      }
    })();
    return () => {
      mounted = false;
    };
  }, [supabase, sb]);

  useEffect(() => {
    setSelectedDate(null);
    setTimezoneInput("");
    setTimezoneError(null);
    if (!plantTimezone) return;
    const [year, monthNumber] = plantCalendarDate(Date.now(), plantTimezone).split("-").map(Number);
    setMonth(new Date(year, monthNumber - 1, 1));
  }, [plantId, plantTimezone]);

  async function saveInitialTimezone() {
    if (!plantId || plantTimezone) return;
    setTimezoneSaving(true);
    setTimezoneError(null);
    try {
      const timezone = requirePlantTimezone(timezoneInput.trim());
      const { data, error } = await sb.schema("liwa").from("plants")
        .update({ timezone }).eq("id", plantId).is("timezone", null)
        .select("id, timezone").single();
      if (error || !data) throw new Error("No se pudo guardar la zona. Se requieren permisos de administrador de la organización.");
      setPlants((old) => old.map((plant) => plant.id === plantId ? { ...plant, timezone: data.timezone } : plant));
    } catch (e: any) {
      setTimezoneError(e.message);
    } finally {
      setTimezoneSaving(false);
    }
  }

  // 2) Cargar calendario desde el endpoint /api/shifts/calendar
  useEffect(() => {
    if (!plantId) {
      setDays([]);
      return;
    }
    let cancelled = false;

    (async () => {
      try {
        setLoading(true);
        setLoadErr(null);

        const year = month.getFullYear();
        const m = month.getMonth();
        const fromDate = new Date(year, m, 1);
        const toDate = new Date(year, m + 1, 0);
        const fmt = (d: Date) =>
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
            2,
            "0"
          )}-${String(d.getDate()).padStart(2, "0")}`;

        const from = fmt(fromDate);
        const to = fmt(toDate);

        const res = await fetch(
          `/api/shifts/calendar?plant_id=${plantId}&from=${from}&to=${to}`
        );
        const j = await res.json();
        if (cancelled) return;
        if (!res.ok || !j.ok) {
          throw new Error(j.error || "Error cargando calendario");
        }
        setDays((j.days ?? []) as CalendarDay[]);
      } catch (e: any) {
        if (!cancelled) {
          setLoadErr(e?.message ?? String(e));
          setDays([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [plantId, month, plantTimezone]);

  // 2.b) Recargar calendario tras crear/editar/borrar
  async function reloadCalendar() {
    if (!plantId) return;
    try {
      const year = month.getFullYear();
      const m = month.getMonth();
      const fromDate = new Date(year, m, 1);
      const toDate = new Date(year, m + 1, 0);
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(d.getDate()).padStart(2, "0")}`;

      const from = fmt(fromDate);
      const to = fmt(toDate);

      const res = await fetch(
        `/api/shifts/calendar?plant_id=${plantId}&from=${from}&to=${to}`
      );
      const j = await res.json();
      if (!res.ok || !j.ok) {
        throw new Error(j.error || "Error recargando calendario");
      }
      setDays((j.days ?? []) as CalendarDay[]);
    } catch (e: any) {
      setLoadErr(e?.message ?? String(e));
      setDays([]);
    }
  }

  // 3) Cargar plantillas y líneas para la planta seleccionada
  useEffect(() => {
    if (!orgId || !plantId) {
      setTemplates([]);
      setLines([]);
      return;
    }
    let cancelled = false;

    (async () => {
      try {
        const [{ data: tpls, error: tErr }, { data: lns, error: lErr }, { data: links, error: kErr }] =
          await Promise.all([
            sb
              .schema("liwa")
              .from("shift_templates")
              .select("id, code, name, is_active, org_id")
              .eq("org_id", orgId)
              .eq("plant_id", plantId)
              .eq("is_active", true)
              .order("starts_at", { ascending: true }),
            sb
              .schema("liwa")
              .from("lines")
              .select("id, code, name, plant_id, is_active")
              .eq("plant_id", plantId)
              .eq("is_active", true)
              .order("code"),
            sb
              .schema("liwa")
              .from("shift_template_lines")
              .select("template_id, line_id")
              .eq("plant_id", plantId),
          ]);
        if (cancelled) return;
        if (kErr) throw kErr;
        const usual: Record<string, string[]> = {};
        for (const l of links ?? []) (usual[l.template_id] ??= []).push(l.line_id);
        setTemplateLines(usual);
        if (tErr) throw tErr;
        if (lErr) throw lErr;

        setTemplates(
          (tpls ?? []).map((t: any) => ({
            id: t.id as string,
            code: (t.code ?? "") as string,
            name: (t.name ?? "") as string,
          }))
        );
        setLines(
          (lns ?? []).map((l: any) => ({
            id: l.id as string,
            code: (l.code ?? "") as string,
            name: (l.name ?? "") as string,
          }))
        );
      } catch (e) {
        if (!cancelled) {
          setTemplates([]);
          setLines([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [orgId, plantId, sb]);

  // 4) Helpers para pintar calendario
  function daysGrid(d: Date) {
    const start = startOfMonth(d);
    const end = endOfMonth(d);
    const startIdx = (start.getDay() + 6) % 7; // Lunes=0
    const totalDays = end.getDate();
    const cells: Array<{ iso?: string; day?: number; inMonth: boolean }> = [];
    for (let i = 0; i < startIdx; i++) cells.push({ inMonth: false });
    for (let day = 1; day <= totalDays; day++) {
      cells.push({
        inMonth: true,
        day,
        iso: isoDay(start.getFullYear(), start.getMonth(), day),
      });
    }
    while (cells.length % 7 !== 0) cells.push({ inMonth: false });
    return cells;
  }

  const cells = useMemo(() => daysGrid(month), [month]);

  const templateSummary = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    for (const d of days) {
      for (const inst of d.instances) {
        const key =
          inst.template_id || inst.template_name || inst.template_code;
        if (!key) continue;
        if (!map.has(key)) {
          map.set(key, {
            code:
              inst.template_code ??
              (inst.template_name ? inst.template_name[0] : "?"),
            name: inst.template_name ?? "(sin nombre)",
          });
        }
      }
    }
    return Array.from(map.values());
  }, [days]);

  // 🔑 Día seleccionado: siempre desde `days`, sin Map intermedio
  const selectedDayData = useMemo(
    () =>
      selectedDate
        ? days.find((d) => d.date === selectedDate) ?? null
        : null,
    [days, selectedDate]
  );

  const currentPlantName = useMemo(
    () => plants.find((p) => p.id === plantId)?.name ?? "",
    [plants, plantId]
  );

  function fmtTime(value: string, inst: CalendarInstance) {
    return formatPlantClock(value, inst.timezone ?? "UTC");
  }

  function overnightLabel(inst: CalendarInstance) {
    const zone = inst.timezone ?? "UTC";
    return plantCalendarDate(inst.starts_at, zone) !== plantCalendarDate(inst.ends_at, zone) ? " (+1d)" : "";
  }

  function resetNewTurnForm() {
    setNewTemplateId("");
    setModalScope("plant");
    setModalLineIds([]);
    setRepeatOn(false);
    setRepeatUntil("");
    setRepeatDays([1, 2, 3, 4, 5]);
  }

  // Propone las líneas habituales del turno; se pueden cambiar antes de guardar.
  function chooseTemplate(id: string) {
    setNewTemplateId(id);
    const usual = (templateLines[id] ?? []).filter((x) => lines.some((l) => l.id === x));
    setModalScope(usual.length ? "lines" : "plant");
    setModalLineIds(usual);
  }

  function toggleLine(id: string) {
    setModalLineIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function onSelectDay(iso?: string) {
    if (!iso) return;
    setSelectedDate(iso);
    setModalMsg("");
    setConfirmId(null);
  }

  // Acciones API: crear / editar / borrar
  async function handleAddShift() {
    if (!selectedDate || !plantId) return;
    if (!plantTimezone) { setModalMsg("Configura la zona horaria de la planta antes de crear turnos."); return; }
    if (!newTemplateId) {
      setModalMsg("Selecciona una plantilla para el nuevo turno.");
      return;
    }
    if (modalScope === "lines" && modalLineIds.length === 0) {
      setModalMsg("Selecciona al menos una línea.");
      return;
    }

    if (repeatOn && (!repeatUntil || repeatUntil < selectedDate)) {
      setModalMsg("Elige hasta qué fecha se repite.");
      return;
    }
    if (repeatOn && repeatDays.length === 0) {
      setModalMsg("Elige al menos un día de la semana.");
      return;
    }

    setModalSaving(true);
    setModalMsg("Creando turno…");
    try {
      const res = await fetch("/api/shifts/calendar/instances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "create",
          plant_id: plantId,
          date: selectedDate,
          template_id: newTemplateId,
          scope: modalScope,
          line_ids: modalScope === "lines" ? modalLineIds : [],
          ...(repeatOn ? { until: repeatUntil, weekdays: repeatDays } : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        throw new Error(j.error || "Error creando turno.");
      }
      const skipped = (j.skipped ?? []) as { date: string; reason: string }[];
      setModalMsg(
        [
          j.created === 1 ? "Turno creado." : `${j.created} turnos creados.`,
          skipped.length
            ? `${skipped.length} ${skipped.length === 1 ? "día saltado" : "días saltados"}: ` +
              skipped.slice(0, 5).map((s) => `${formatCalendarDate(s.date)} (${s.reason.replace(/\.$/, "")})`).join(", ") +
              (skipped.length > 5 ? "…" : ".")
            : "",
        ].filter(Boolean).join(" ")
      );
      resetNewTurnForm();
      await reloadCalendar();
    } catch (e: any) {
      setModalMsg(e?.message ?? "Error creando turno.");
    } finally {
      setModalSaving(false);
    }
  }

  function handleEditTemplateChange(instanceId: string, value: string) {
    setEditTemplates((prev) => ({ ...prev, [instanceId]: value }));
  }

  async function handleApplyEditTemplate(instanceId: string) {
    if (!plantId) return;
    const template_id = editTemplates[instanceId];
    if (!template_id) {
      setModalMsg("Selecciona una plantilla para aplicar al turno.");
      return;
    }

    setModalSaving(true);
    setModalMsg("Actualizando turno…");
    try {
      const res = await fetch("/api/shifts/calendar/instances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "edit",
          instance_id: instanceId,
          template_id,
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        throw new Error(j.error || "Error actualizando turno.");
      }
      setModalMsg("Turno actualizado.");
      await reloadCalendar();
    } catch (e: any) {
      setModalMsg(e?.message ?? "Error actualizando turno.");
    } finally {
      setModalSaving(false);
    }
  }

  async function handleDeleteShift(id: string, following = false) {
    if (!plantId) return;
    setConfirmId(null);
    setModalSaving(true);
    setModalMsg("Eliminando turno…");
    try {
      const res = await fetch("/api/shifts/calendar/instances", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, following }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        throw new Error(j.error || "Error eliminando turno.");
      }
      setModalMsg(
        (j.deleted === 1 ? "Turno eliminado." : `${j.deleted} turnos eliminados.`) +
          (j.kept ? ` ${j.kept} con datos se ${j.kept === 1 ? "ha conservado" : "han conservado"}.` : "")
      );
      await reloadCalendar();
    } catch (e: any) {
      setModalMsg(e?.message ?? "Error eliminando turno.");
    } finally {
      setModalSaving(false);
    }
  }

  const selectedInstances = selectedDayData?.instances ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <h2 className="text-lg font-medium">Calendario de turnos</h2>
        <div className="flex items-center gap-2">
          <button
            className="px-3 py-2 text-sm rounded-md border border-slate-700 hover:bg-slate-900"
            onClick={() => setMonth(addMonths(month, -1))}
          >
            ← Mes anterior
          </button>
          <div className="text-sm text-slate-300 min-w-[160px] text-center">
            {month.toLocaleDateString("es-ES", {
              month: "long",
              year: "numeric",
            })}
          </div>
          <button
            className="px-3 py-2 text-sm rounded-md border border-slate-700 hover:bg-slate-900"
            onClick={() => setMonth(addMonths(month, +1))}
          >
            Mes siguiente →
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Field label="Planta">
          {err ? (
            <div className="text-xs text-red-400">{err}</div>
          ) : plants.length <= 1 ? (
            <input
              value={plants[0]?.name ?? "—"}
              disabled
              className="input"
            />
          ) : (
            <select
              value={plantId}
              onChange={(e) => setPlantId(e.target.value)}
              className="input"
            >
              <option value="">— Selecciona —</option>
              {plants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </Field>

        {plantId && (
          <Field label="Zona horaria de la planta">
            {plantTimezone ? <div className="text-sm text-slate-200">{plantTimezone}</div> : (
              <div className="flex flex-col gap-1">
                <div className="flex gap-2">
                  <input className="input" placeholder="Europe/Madrid" value={timezoneInput}
                    disabled={timezoneSaving} onChange={(e) => setTimezoneInput(e.target.value)} />
                  <button type="button" className="btn" disabled={timezoneSaving || !timezoneInput.trim()}
                    onClick={saveInitialTimezone}>Guardar</button>
                </div>
                <span className="text-xs text-slate-500">Sin zona configurada no se pueden crear turnos. Ej.: America/Panama.</span>
                {timezoneError && <span className="text-xs text-red-400">{timezoneError}</span>}
              </div>
            )}
          </Field>
        )}
        <Field label="Plantillas detectadas en el mes">
          <div className="flex gap-2 flex-wrap">
            {templateSummary.length ? (
              templateSummary.map((t) => (
                <span
                  key={t.code + t.name}
                  className="px-2 py-1 rounded-md border border-slate-700 text-xs text-slate-300"
                >
                  {t.code} · {t.name}
                </span>
              ))
            ) : (
              <span className="text-xs text-slate-500">
                No hay turnos en este rango de fechas.
              </span>
            )}
          </div>
        </Field>
      </div>

      {/* Grid calendario */}
      {!plantId ? (
        <EmptyState hint="Selecciona una planta para ver el calendario." />
      ) : loading ? (
        <SkeletonTable />
      ) : loadErr ? (
        <div className="text-sm text-red-400">{loadErr}</div>
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          <div className="grid grid-cols-7 text-xs bg-slate-950/70 text-slate-400">
            {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => (
              <div
                key={d}
                className="px-2 py-2 border-b border-slate-800 text-center"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((c, idx) => {
              if (!c.inMonth)
                return (
                  <div
                    key={idx}
                    className="h-24 border-b border-slate-800 bg-slate-950/40"
                  />
                );
              // Día desde `days` directamente
              const day = c.iso
                ? days.find((d) => d.date === c.iso)
                : undefined;
              const instances = day?.instances ?? [];
              const visible = instances.slice(0, 3);

              return (
                <button
                  key={c.iso}
                  onClick={() => onSelectDay(c.iso)}
                  className="h-24 text-left p-2 border-b border-slate-800 border-r last:border-r-0 hover:bg-white/[0.04]"
                >
                  <div className="text-xs text-slate-400">{c.day}</div>
                  {instances.length === 0 ? (
                    <div className="mt-1 text-[11px] text-slate-500">—</div>
                  ) : (
                    <div className="mt-1 flex flex-col gap-0.5 text-[11px] leading-tight">
                      {visible.map((inst) => {
                        const code =
                          inst.template_code ??
                          (inst.template_name
                            ? inst.template_name[0]
                            : "?");
                        return (
                          <div
                            key={inst.id}
                            className="flex items-center gap-1 truncate"
                          >
                            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-600 text-[10px] font-mono">
                              {code}
                            </span>
                            <span className="truncate text-slate-300">
                              {fmtTime(inst.starts_at, inst)}–
                              {fmtTime(inst.ends_at, inst)}{overnightLabel(inst)}
                            </span>
                            {inst.line_count > 0 && (
                              <span className="text-[9px] text-emerald-400 shrink-0">
                                {inst.line_count}L
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {instances.length > 3 && (
                        <div className="text-[10px] text-slate-500">
                          +{instances.length - 3} turno
                          {instances.length - 3 > 1 ? "s" : ""} más…
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal de detalle (siempre que haya fecha seleccionada, aunque no haya turnos) */}
      {selectedDate && (
        <Modal
          title={`Turnos del ${formatCalendarDate(selectedDate)}`}
          onClose={() => {
            setSelectedDate(null);
            setModalMsg("");
            resetNewTurnForm();
          }}
        >
          <div className="space-y-4 text-sm">
            <div className="text-xs text-slate-400">
              Planta: <span className="text-slate-200">{currentPlantName}</span>
            </div>

            {/* Turnos existentes */}
            {selectedInstances.length === 0 ? (
              <div className="text-sm text-slate-400">
                No hay turnos configurados para este día.
              </div>
            ) : (
              <div className="space-y-2">
                {selectedInstances.map((inst) => (
                  <div
                    key={inst.id}
                    className="border border-slate-800 rounded-md p-2 space-y-2"
                  >
                    <div className="flex justify-between items-center">
                      <div>
                        <div className="font-medium">
                          {inst.template_name ?? "(sin nombre)"}
                        </div>
                        <div className="text-xs text-slate-400">
                          Horario: {formatPlantDateTime(inst.starts_at, inst.timezone)} –{" "}
                          {formatPlantDateTime(inst.ends_at, inst.timezone)} · {inst.timezone ?? "UTC (sin zona configurada)"}
                          {inst.time_basis !== "plant_local" && " · Histórico conservado"}
                        </div>
                        <div className="text-xs text-slate-400">
                          Ámbito:{" "}
                          {inst.line_count > 0
                            ? `${inst.line_count} línea${
                                inst.line_count > 1 ? "s" : ""
                              }`
                            : "Planta completa"}
                        </div>
                      </div>
                      <button
                        className="text-xs text-red-400 hover:text-red-300"
                        onClick={() => setConfirmId(inst.id)}
                        disabled={modalSaving}
                      >
                        Eliminar
                      </button>
                    </div>

                    {confirmId === inst.id && (
                      <div className="rounded-md border border-red-900 p-2 text-xs space-y-2">
                        <div>¿Qué quieres eliminar? Los turnos con producción o paros no se borran.</div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            className="px-2 py-1 rounded-md border border-red-700 text-red-300 hover:bg-red-600/10"
                            onClick={() => handleDeleteShift(inst.id)}
                            disabled={modalSaving}
                          >
                            Solo este día
                          </button>
                          <button
                            className="px-2 py-1 rounded-md border border-red-700 text-red-300 hover:bg-red-600/10"
                            onClick={() => handleDeleteShift(inst.id, true)}
                            disabled={modalSaving}
                          >
                            Este y los siguientes
                          </button>
                          <button
                            className="px-2 py-1 rounded-md border border-slate-700"
                            onClick={() => setConfirmId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                      <select
                        className="input text-xs"
                        value={
                          editTemplates[inst.id] ??
                          inst.template_id ??
                          ""
                        }
                        onChange={(e) =>
                          handleEditTemplateChange(
                            inst.id,
                            e.target.value
                          )
                        }
                      >
                        <option value="">
                          — Mantener plantilla actual —
                        </option>
                        {templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.code} · {t.name}
                          </option>
                        ))}
                      </select>
                      <button
                        className="px-3 py-1 text-xs rounded-md border border-sky-600 hover:bg-sky-600/10 disabled:opacity-60"
                        onClick={() => handleApplyEditTemplate(inst.id)}
                        disabled={
                          modalSaving ||
                          !(editTemplates[inst.id] ?? inst.template_id)
                        }
                      >
                        Aplicar
                      </button>
                    </div>
                    <ShiftStops
                      key={inst.id + inst.starts_at + inst.ends_at}
                      shiftId={inst.id}
                      zone={inst.timezone ?? "UTC"}
                      lines={lines}
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Nueva instancia para este día */}
            <div className="border-t border-slate-800 pt-3 space-y-2">
              <div className="text-sm font-medium">
                Nuevo turno para este día
              </div>

              <Field label="Plantilla">
                <select
                  className="input"
                  value={newTemplateId}
                  onChange={(e) => chooseTemplate(e.target.value)}
                >
                  <option value="">— Selecciona —</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} · {t.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Ámbito">
                <div className="flex items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="radio"
                      name="scope"
                      className="!w-auto"
                      value="plant"
                      checked={modalScope === "plant"}
                      onChange={() => setModalScope("plant")}
                    />
                    <span>Planta completa</span>
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="radio"
                      name="scope"
                      className="!w-auto"
                      value="lines"
                      checked={modalScope === "lines"}
                      onChange={() => setModalScope("lines")}
                    />
                    <span>Líneas específicas</span>
                  </label>
                </div>
              </Field>

              {modalScope === "lines" && (
                <div className="space-y-1">
                  <div className="text-xs text-slate-400">
                    Selecciona líneas:
                  </div>
                  <div className="grid grid-cols-2 gap-2 max-h-32 overflow-auto">
                    {lines.map((l) => (
                      <label
                        key={l.id}
                        className="flex items-center gap-2 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={modalLineIds.includes(l.id)}
                          onChange={() => toggleLine(l.id)}
                        />
                        <span>
                          {l.code} · {l.name}
                        </span>
                      </label>
                    ))}
                    {lines.length === 0 && (
                      <div className="text-[11px] text-slate-500 col-span-2">
                        No hay líneas activas en esta planta.
                      </div>
                    )}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  className="!w-auto"
                  checked={repeatOn}
                  onChange={(e) => setRepeatOn(e.target.checked)}
                />
                <span>Repetir este turno</span>
              </label>
              {repeatOn && (
                <div className="space-y-2 rounded-md border border-slate-800 p-2">
                  <div className="flex gap-1" role="group" aria-label="Días de la semana">
                    {["L", "M", "X", "J", "V", "S", "D"].map((d, i) => {
                      const on = repeatDays.includes(i + 1);
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={on}
                          aria-label={["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"][i]}
                          className={`h-8 w-8 rounded-md border text-xs ${
                            on ? "border-sky-500 bg-sky-600 text-white" : "border-slate-700 text-slate-300"
                          }`}
                          onClick={() =>
                            setRepeatDays((prev) =>
                              on ? prev.filter((x) => x !== i + 1) : [...prev, i + 1]
                            )
                          }
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                  <Field label="Hasta (incluido, seis meses como máximo)">
                    <input
                      type="date"
                      className="input"
                      min={selectedDate}
                      value={repeatUntil}
                      onChange={(e) => setRepeatUntil(e.target.value)}
                    />
                  </Field>
                </div>
              )}

              {modalMsg && (
                <div ref={showMessage} key={modalMsg} role="status" className="text-xs text-slate-200">
                  {modalMsg}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs rounded-md border border-slate-700"
                  onClick={() => {
                    resetNewTurnForm();
                    setModalMsg("");
                  }}
                  disabled={modalSaving}
                >
                  Limpiar
                </button>
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-60"
                  onClick={handleAddShift}
                  disabled={modalSaving || !plantTimezone}
                >
                  Añadir turno
                </button>
              </div>

              <div className="text-[11px] text-slate-500 pt-1">
                La producción y los paros que lleguen se asignan solos al turno de su hora y su línea.
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* =================== UI HELPERS COMUNES =================== */

function SkeletonTable() {
  return (
    <div className="w-full border border-slate-800 rounded-md">
      <div className="h-10 border-b border-slate-800" />
      <div className="h-10 border-b border-slate-800" />
      <div className="h-10 border-b border-slate-800" />
      <div className="h-10 border-b border-slate-800" />
    </div>
  );
}

function EmptyState({ hint }: { hint?: string }) {
  return (
    <div className="p-6 border border-slate-800 rounded-md text-sm text-slate-400">
      <div className="font-medium text-slate-200 mb-1">Sin registros</div>
      <div>{hint ?? "No se encontraron registros para mostrar."}</div>
    </div>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text_base font-semibold">{title}</h3>
          <button
            className="text-slate-400 hover:text-slate-200"
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1">
      <label className="text-xs text-slate-400">{label}</label>
      {children}
    </div>
  );
}

function Actions({
  onCancel,
  saving,
}: {
  onCancel: () => void;
  saving: boolean;
}) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button
        type="button"
        onClick={onCancel}
        className="px-3 py-2 text-sm rounded-md border border-slate-800"
      >
        Cancelar
      </button>
      <button
        type="submit"
        disabled={saving}
        className="px-3 py-2 text-sm rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-60"
      >
        {saving ? "Guardando…" : "Guardar"}
      </button>
    </div>
  );
}


/* =================== TAXONOMÍA =================== */
type TaxNode = {
  id: string;
  parent_id: string | null;
  name: string;
  is_active: boolean;
  requires_detail: boolean;
  is_planned: boolean;
  org_id: string;
  plant_id: string | null;
};

function TaxonomyTab({ parentClient }: { parentClient: ReturnType<typeof createClientComponentClient> }) {
  const sb = parentClient as any;
  const [nodes, setNodes] = useState<TaxNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);

  // Modal state
  const [modal, setModal] = useState<null | "add">(null);
  const [addParentId, setAddParentId] = useState<string | null>(null); // null = N1
  const [addName, setAddName] = useState("");
  const [addRequiresDetail, setAddRequiresDetail] = useState(false);
  const [addPlanned, setAddPlanned] = useState(false);
  const [saving, setSaving] = useState(false);

  // Inline rename
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState("");

  async function load() {
    setLoading(true);
    setErr(null);
    const { data: userRes } = await sb.auth.getUser();
    if (!userRes?.user) { setErr("Sin sesion"); setLoading(false); return; }

    // Obtener org_id igual que las otras tabs: via org_members
    const { data: memberships } = await sb
      .schema("liwa")
      .from("org_members")
      .select("org_id")
      .eq("user_id", userRes.user.id)
      .eq("status", "active")
      .limit(1);
    const oid = memberships?.[0]?.org_id ?? null;
    setOrgId(oid);
    if (!oid) { setErr("No se pudo obtener la organización"); setLoading(false); return; }

    const { data, error } = await sb
      .schema("liwa")
      .from("taxonomy_nodes")
      .select("id, parent_id, name, is_active, requires_detail, is_planned, org_id, plant_id")
      .eq("org_id", oid)
      .order("name", { ascending: true });

    if (error) setErr(error.message);
    else setNodes((data ?? []) as TaxNode[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  // Árbol: N1 (sin parent), N2 (hijos de N1), N3 (hijos de N2)
  const n1 = nodes.filter(n => n.parent_id === null);
  function childrenOf(id: string) { return nodes.filter(n => n.parent_id === id); }

  async function toggleActive(node: TaxNode) {
    const { error } = await sb.schema("liwa").from("taxonomy_nodes")
      .update({ is_active: !node.is_active }).eq("id", node.id);
    if (error) { setErr(error.message); return; }
    setNodes(prev => prev.map(n => n.id === node.id ? { ...n, is_active: !n.is_active } : n));
  }

  // El tipo se aplica también a todo lo que cuelga: el paro toma el de su último nivel.
  async function togglePlanned(node: TaxNode) {
    const ids = [node.id];
    for (let i = 0; i < ids.length; i++) ids.push(...childrenOf(ids[i]).map(c => c.id));
    const planned = !node.is_planned;
    setSaving(true);
    setErr(null);
    const { data, error } = await sb.schema("liwa").from("taxonomy_nodes")
      .update({ is_planned: planned }).in("id", ids).select("id");
    setSaving(false);
    if (error) { setErr(error.message); return; }
    if (!data?.length) { setErr("No tienes permiso para cambiar las causas."); return; }
    const changed = new Set(data.map((d: { id: string }) => d.id));
    setNodes(prev => prev.map(n => changed.has(n.id) ? { ...n, is_planned: planned } : n));
  }

  async function saveRename() {
    if (!renameId || !renameName.trim()) return;
    setSaving(true);
    const { error } = await sb.schema("liwa").from("taxonomy_nodes")
      .update({ name: renameName.trim() }).eq("id", renameId);
    setSaving(false);
    if (error) { setErr(error.message); return; }
    setNodes(prev => prev.map(n => n.id === renameId ? { ...n, name: renameName.trim() } : n));
    setRenameId(null);
    setRenameName("");
  }

  async function saveAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!addName.trim() || !orgId) return;
    setSaving(true);
    const { data, error } = await sb.schema("liwa").from("taxonomy_nodes")
      .insert({
        org_id: orgId,
        parent_id: addParentId,
        name: addName.trim(),
        requires_detail: addRequiresDetail,
        is_planned: addPlanned,
        is_active: true,
      })
      .select()
      .single();
    setSaving(false);
    if (error) { setErr(error.message); return; }
    setNodes(prev => [...prev, data as TaxNode]);
    setModal(null);
    setAddName("");
    setAddRequiresDetail(false);
    setAddParentId(null);
  }

  function openAddModal(parentId: string | null) {
    setErr(null);
    setAddParentId(parentId);
    setAddName("");
    setAddRequiresDetail(false);
    setAddPlanned(nodes.find(n => n.id === parentId)?.is_planned ?? false);
    setModal("add");
  }

  function levelLabel(parentId: string | null) {
    if (!parentId) return "N1 (raíz)";
    const parent = nodes.find(n => n.id === parentId);
    if (!parent) return "N2";
    return parent.parent_id ? "N3" : "N2";
  }

  function renderNode(node: TaxNode, depth: number) {
    const children = childrenOf(node.id);
    const isRenaming = renameId === node.id;
    const canAddChild = depth < 2; // N1→N2→N3 máximo 3 niveles
    const indent = depth * 20;

    return (
      <div key={node.id}>
        <div
          className={[
            "flex items-center gap-2 py-1.5 px-3 rounded-md group",
            node.is_active ? "" : "opacity-40",
            depth === 0 ? "font-medium" : "text-sm text-slate-300",
          ].join(" ")}
          style={{ paddingLeft: `${12 + indent}px` }}
        >
          {/* Icono nivel */}
          <span className="text-slate-500 text-xs w-4 shrink-0">
            {depth === 0 ? "N1" : depth === 1 ? "N2" : "N3"}
          </span>

          {/* Nombre o input de rename */}
          {isRenaming ? (
            <input
              autoFocus
              className="flex-1 bg-slate-800 border border-slate-600 rounded px-2 py-0.5 text-sm"
              value={renameName}
              onChange={e => setRenameName(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") saveRename(); if (e.key === "Escape") setRenameId(null); }}
            />
          ) : (
            <span className="flex-1 min-w-0 break-words">{node.name}</span>
          )}

          {/* Tipo: decide si el paro descuenta del OEE */}
          <button
            type="button"
            role="switch"
            aria-checked={node.is_planned}
            aria-label={`${node.name}: planificado`}
            title={node.is_planned ? "Planificado: no descuenta del OEE. Pulsa para cambiarlo." : "No planificado: descuenta del OEE. Pulsa para cambiarlo."}
            disabled={saving}
            onClick={() => togglePlanned(node)}
            className={[
              "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-normal",
              node.is_planned
                ? "border-sky-400/40 bg-sky-400/10 text-sky-200"
                : "border-slate-600 text-slate-400 hover:text-slate-200",
            ].join(" ")}
          >
            {node.is_planned ? "Planificado" : "No planificado"}
          </button>

          {/* Acciones */}
          <span className="flex shrink-0 gap-1">
            {isRenaming ? (
              <>
                <button
                  className="text-sky-400 text-xs px-2 py-0.5 rounded hover:bg-slate-800"
                  onClick={saveRename} disabled={saving}
                >
                  Guardar
                </button>
                <button
                  className="text-slate-400 text-xs px-2 py-0.5 rounded hover:bg-slate-800"
                  onClick={() => setRenameId(null)}
                >
                  Cancelar
                </button>
              </>
            ) : (
              <>
                {canAddChild && (
                  <button
                    title="Añadir hijo"
                    className="text-xs px-1.5 py-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-sky-400"
                    onClick={() => openAddModal(node.id)}
                  >
                    ＋
                  </button>
                )}
                <button
                  title="Renombrar"
                  className="text-xs px-1.5 py-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-yellow-400"
                  onClick={() => { setRenameId(node.id); setRenameName(node.name); }}
                >
                  ✏
                </button>
                <button
                  title={node.is_active ? "Desactivar" : "Activar"}
                  className={`text-xs px-1.5 py-0.5 rounded hover:bg-slate-800 ${node.is_active ? "text-slate-400 hover:text-red-400" : "text-slate-500 hover:text-green-400"}`}
                  onClick={() => toggleActive(node)}
                >
                  {node.is_active ? "⏸" : "▶"}
                </button>
              </>
            )}
          </span>
        </div>

        {/* Hijos */}
        {children.map(child => renderNode(child, depth + 1))}
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold">Taxonomía de paros</h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Árbol N1 → N2 → N3 que usan los operarios para clasificar paros. Los planificados
            no descuentan del OEE. Al cambiar un nivel cambian también los que cuelgan de él;
            los paros ya clasificados se quedan como están.
          </p>
        </div>
        <button
          className="ml-3 flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-sky-600 px-3 py-2 text-sm text-white hover:bg-sky-500"
          onClick={() => openAddModal(null)}
        >
          + Añadir N1
        </button>
      </div>

      {err && (
        <div className="mb-3 rounded-md bg-red-950 border border-red-800 px-3 py-2 text-sm text-red-300">
          {err}
        </div>
      )}

      {loading ? (
        <SkeletonTable />
      ) : n1.length === 0 ? (
        <EmptyState hint="Aún no hay categorías. Añade una N1 para empezar." />
      ) : (
        <div className="rounded-xl border border-slate-800 divide-y divide-slate-800/60 bg-slate-950/40">
          {n1.map(node => renderNode(node, 0))}
        </div>
      )}

      {/* Botón mostrar/ocultar inactivos */}
      {!loading && nodes.some(n => !n.is_active) && (
        <p className="mt-2 text-xs text-slate-500">
          Los nodos en gris están desactivados y no aparecen al clasificar.
        </p>
      )}

      {/* Modal añadir */}
      {modal === "add" && (
        <Modal
          title={`Nuevo nodo ${levelLabel(addParentId)}`}
          onClose={() => setModal(null)}
        >
          <form onSubmit={saveAdd} className="grid gap-3">
            <Field label="Nombre">
              <input
                autoFocus
                required
                className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
                placeholder={addParentId ? "ej: Fallo de rodamiento" : "ej: Mecánico"}
                value={addName}
                onChange={e => setAddName(e.target.value)}
              />
            </Field>
            {addParentId && (
              <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addRequiresDetail}
                  onChange={e => setAddRequiresDetail(e.target.checked)}
                  className="rounded"
                />
                Requiere detalle adicional
              </label>
            )}
            <label className="flex items-start gap-2 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={addPlanned}
                onChange={e => setAddPlanned(e.target.checked)}
                className="mt-0.5 !w-auto shrink-0 rounded"
              />
              <span>
                Paro planificado
                <span className="block text-xs text-slate-400">
                  No descuenta del OEE (descansos, limpieza, cambio de producto…).
                </span>
              </span>
            </label>
            <Actions onCancel={() => setModal(null)} saving={saving} />
          </form>
        </Modal>
      )}
    </div>
  );
}
