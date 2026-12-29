"use client";

import { useEffect, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { finalCauses } from "@/lib/machine-cause";
import type { CauseNode } from "@/lib/machine-cause";
import { TABLET_BUTTONS } from "@/lib/tablet";

type Node = CauseNode & { org_id: string };

/** Los botones que ofrece la tablet de una máquina, y las causas nuevas que hagan falta. */
export default function TabletCauses({ machineId, onClose }: { machineId: string; onClose: () => void }) {
  const [sb] = useState(() => (createClientComponentClient() as any).schema("liwa"));
  const [machine, setMachine] = useState<{ org_id: string; plant_id: string } | null>(null);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [microstop, setMicrostop] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const m = await sb.from("machines").select("org_id, plant_id").eq("id", machineId).single();
      if (m.error) { if (alive) { setErr(m.error.message); setBusy(false); } return; }
      const [n, c, d] = await Promise.all([
        sb.from("taxonomy_nodes")
          .select("id, org_id, parent_id, name, plant_id, is_active, is_planned, requires_detail")
          .eq("org_id", m.data.org_id).order("name").limit(5000),
        sb.from("tablet_causes").select("taxonomy_node_id").eq("machine_id", machineId).order("position"),
        sb.from("microstop_defaults").select("l3_id")
          .eq("org_id", m.data.org_id).eq("plant_id", m.data.plant_id).maybeSingle(),
      ]);
      if (!alive) return;
      const bad = n.error ?? c.error ?? d.error;
      if (bad) setErr(bad.message);
      setMachine(m.data);
      setNodes(n.data ?? []);
      setMicrostop(d.data?.l3_id ?? null);
      const usable = new Set(finalCauses((n.data ?? []) as Node[], m.data.plant_id).map((x) => x.id));
      setChosen((c.data ?? []).map((x: any) => x.taxonomy_node_id).filter((id: string) => usable.has(id)));
      setBusy(false);
    })();
    return () => { alive = false; };
  }, [sb, machineId]);

  const plantId = machine?.plant_id ?? "";
  const causes = finalCauses(nodes, plantId).filter((n) => n.id !== microstop);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // Una causa nueva cuelga del segundo nivel, donde ya hay otras causas.
  const groups = nodes.filter((n) => n.is_active !== false && n.parent_id && !byId.get(n.parent_id)?.parent_id
    && (n.plant_id === null || n.plant_id === plantId) && nodes.some((c) => c.parent_id === n.id && c.id !== microstop));
  const full = chosen.length >= TABLET_BUTTONS;

  const toggle = (id: string) =>
    setChosen((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : full ? prev : [...prev, id]);

  async function add() {
    const group = byId.get(parent);
    if (!group || !name.trim()) { setErr("Escribe la causa y elige su grupo."); return; }
    setBusy(true);
    setErr(null);
    const { data, error } = await sb.from("taxonomy_nodes")
      .insert({ org_id: group.org_id, plant_id: group.plant_id, parent_id: group.id, name: name.trim(),
        is_planned: group.is_planned, requires_detail: false, is_active: true })
      .select("id, org_id, parent_id, name, plant_id, is_active, is_planned, requires_detail").single();
    setBusy(false);
    if (error) { setErr(error.code === "42501" ? "No tienes permiso para crear causas." : error.message); return; }
    setNodes((prev) => [...prev, data]);
    if (!full) setChosen((prev) => [...prev, data.id]);
    setName("");
  }

  async function save() {
    setBusy(true);
    setErr(null);
    const { error } = await sb.rpc("set_tablet_causes", { p_machine_id: machineId, p_causes: chosen });
    setBusy(false);
    if (error) setErr(error.message);
    else onClose();
  }

  return (
    <div className="space-y-4 text-sm">
      <p className="text-slate-400">
        Elige hasta {TABLET_BUTTONS} causas, en el orden en que quieres verlas. Si no eliges ninguna, LIWA
        pone las más usadas en esta máquina. Las demás quedan en «Otra causa».
      </p>
      <ul className="max-h-72 divide-y divide-slate-800 overflow-y-auto rounded-md border border-slate-800">
        {causes.map((c) => {
          const at = chosen.indexOf(c.id);
          return (
            <li key={c.id}>
              <button type="button" aria-pressed={at >= 0} disabled={at < 0 && full} onClick={() => toggle(c.id)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-900 disabled:opacity-40">
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs ${
                  at >= 0 ? "bg-sky-600 text-white" : "border border-slate-600"}`}>{at >= 0 ? at + 1 : ""}</span>
                <span className="min-w-0 flex-1">{c.name}</span>
                <span className="text-xs text-slate-500">{c.parent_id && byId.get(c.parent_id)?.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
        <input value={name} onChange={(e) => setName(e.target.value)} className="input" maxLength={60}
          placeholder="Causa nueva" aria-label="Causa nueva" />
        <select value={parent} onChange={(e) => setParent(e.target.value)} className="input" aria-label="Grupo">
          <option value="">Grupo…</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <button type="button" onClick={add} disabled={busy} className="rounded-md border border-slate-700 px-3 py-2 hover:bg-slate-900 disabled:opacity-60">
          Añadir
        </button>
      </div>
      {err && <div role="alert" className="text-xs text-red-400">{err}</div>}
      <div className="flex items-center justify-between gap-2 pt-1">
        <a href={`/tablet/${machineId}`} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">Abrir la tablet</a>
        <button type="button" onClick={save} disabled={busy || !machine}
          className="rounded-md bg-sky-600 px-3 py-2 text-white hover:bg-sky-500 disabled:opacity-60">
          {busy ? "Un momento…" : "Guardar"}
        </button>
      </div>
    </div>
  );
}
