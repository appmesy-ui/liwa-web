import { useEffect, useState } from "react";
import { finalCauses } from "@/lib/machine-cause";
import type { CauseNode } from "@/lib/machine-cause";
import { TABLET_BUTTONS } from "@/lib/tablet";
import { Dialog, Form, db, friendly, useAction } from "./parts";
import c from "./settings.module.css";

type Node = CauseNode & { org_id: string };
const FIELDS = "id, org_id, parent_id, name, plant_id, is_active, is_planned, requires_detail";

/** Los botones que ofrece la tablet de una máquina, y las causas nuevas que hagan falta. */
export function TabletCauses({ machine, onClose }: { machine: { id: string; name: string }; onClose: () => void }) {
  const [plantId, setPlantId] = useState<string | null>(null);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [microstop, setMicrostop] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    let alive = true;
    (async () => {
      const m = await db().from("machines").select("org_id, plant_id").eq("id", machine.id).single();
      if (m.error) return alive && setError(friendly(m.error));
      const [n, chosenNow, micro] = await Promise.all([
        db().from("taxonomy_nodes").select(FIELDS).eq("org_id", m.data.org_id).order("name").limit(5000),
        db().from("tablet_causes").select("taxonomy_node_id").eq("machine_id", machine.id).order("position"),
        db().from("microstop_defaults").select("l3_id").eq("org_id", m.data.org_id).eq("plant_id", m.data.plant_id).maybeSingle(),
      ]);
      if (!alive) return;
      const bad = n.error ?? chosenNow.error ?? micro.error;
      if (bad) return setError(friendly(bad));
      const usable = new Set(finalCauses(n.data as Node[], m.data.plant_id).map((x) => x.id));
      setNodes(n.data);
      setMicrostop(micro.data?.l3_id ?? null);
      setChosen(chosenNow.data.map((x: any) => x.taxonomy_node_id).filter((id: string) => usable.has(id)));
      setPlantId(m.data.plant_id);
    })();
    return () => { alive = false; };
  }, [machine.id, setError]);

  const causes = plantId ? finalCauses(nodes, plantId).filter((n) => n.id !== microstop) : [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // Una causa nueva cuelga del segundo nivel, donde ya hay otras causas.
  const groups = nodes.filter((n) => n.is_active !== false && n.parent_id && !byId.get(n.parent_id)?.parent_id
    && (n.plant_id === null || n.plant_id === plantId) && nodes.some((x) => x.parent_id === n.id && x.id !== microstop));
  const full = chosen.length >= TABLET_BUTTONS;
  const toggle = (id: string) => setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : full ? prev : [...prev, id]));

  const add = () => {
    const group = byId.get(parent);
    if (!group || !name.trim()) return setError("Escribe la causa y elige su grupo.");
    run(async () => {
      const { data, error: failed } = await db().from("taxonomy_nodes").insert({
        org_id: group.org_id, plant_id: group.plant_id, parent_id: group.id, name: name.trim(),
        is_planned: group.is_planned, requires_detail: false, is_active: true,
      }).select(FIELDS).single();
      if (failed) throw new Error(friendly(failed));
      setNodes((prev) => [...prev, data]);
      if (!full) setChosen((prev) => [...prev, data.id]);
      setName("");
    });
  };
  const save = () => run(async () => {
    const { error: failed } = await db().rpc("set_tablet_causes", { p_machine_id: machine.id, p_causes: chosen });
    if (failed) throw new Error(friendly(failed));
    onClose();
  });

  return (
    <Dialog title={`Tablet de ${machine.name}`} onClose={onClose}>
      <Form error={error} busy={busy} disabled={!plantId} onSubmit={save}
        action={<a href={`/tablet/${machine.id}`} target="_blank" rel="noreferrer" className={c.link}>Abrir la tablet</a>}>
        <p className={c.hint}>Hasta {TABLET_BUTTONS} causas, en el orden en que las toques. Sin ninguna, salen las más usadas.</p>
        <ul className={c.order}>
          {causes.map((x) => {
            const at = chosen.indexOf(x.id);
            return (
              <li key={x.id}>
                <button type="button" aria-pressed={at >= 0} disabled={at < 0 && full} onClick={() => toggle(x.id)}>
                  <i>{at >= 0 && at + 1}</i>{x.name}<small>{x.parent_id && byId.get(x.parent_id)?.name}</small>
                </button>
              </li>
            );
          })}
        </ul>
        <div className={c.add}>
          <input value={name} maxLength={60} placeholder="Causa nueva" aria-label="Causa nueva" onChange={(e) => setName(e.target.value)} />
          <select value={parent} aria-label="Grupo" onChange={(e) => setParent(e.target.value)}>
            <option value="">Grupo</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <button type="button" className={c.link} disabled={busy} onClick={add}>Añadir</button>
        </div>
      </Form>
    </Dialog>
  );
}
