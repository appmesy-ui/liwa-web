export type OutputMachine = {
  id: string;
  code: string | null;
  line_id: string | null;
  is_active: boolean | null;
  is_line_output: boolean | null;
};

/**
 * Última máquina de cada línea: la marcada en Configuración o, si la línea solo
 * tiene una, esa. Las líneas sin ninguna de las dos no aparecen.
 */
export function outputByLine(machines: OutputMachine[]): Map<string, OutputMachine> {
  const byLine = new Map<string, OutputMachine[]>();
  for (const m of machines) {
    if (!m.line_id || m.is_active === false) continue;
    byLine.set(m.line_id, [...(byLine.get(m.line_id) ?? []), m]);
  }
  const out = new Map<string, OutputMachine>();
  for (const [lineId, list] of byLine) {
    const last = list.find((m) => m.is_line_output) ?? (list.length === 1 ? list[0] : null);
    if (last) out.set(lineId, last);
  }
  return out;
}

export async function loadLineOutputs(sb: any, orgId: string): Promise<Map<string, OutputMachine>> {
  const { data, error } = await sb.from("machines")
    .select("id, code, line_id, is_active, is_line_output").eq("org_id", orgId);
  if (error) throw error;
  return outputByLine((data ?? []) as OutputMachine[]);
}

type UnitRow = {
  line_id: string | null;
  machine_id: string | null;
  shift_instance_id: string;
  good_units: number | null;
};

/** Unidades buenas que han salido de la última máquina. Null si la línea no la tiene indicada. */
export function finishedUnits(
  rows: UnitRow[], lineId: string, output: OutputMachine | undefined, inShift: (id: string) => boolean = () => true
): number | null {
  if (!output) return null;
  return rows.reduce((sum, r) =>
    r.line_id === lineId && r.machine_id === output.id && inShift(r.shift_instance_id)
      ? sum + Number(r.good_units ?? 0) : sum, 0);
}

export type LinePlace = { code: string | null; line_position?: number | null; is_output: boolean };

/** Orden dentro de la línea: el puesto elegido, luego las que no lo tienen, y la última máquina siempre al final. */
export const byLinePlace = (a: LinePlace, b: LinePlace) =>
  Number(a.is_output) - Number(b.is_output) ||
  (a.line_position ?? 9999) - (b.line_position ?? 9999) ||
  (a.code ?? "").localeCompare(b.code ?? "");
