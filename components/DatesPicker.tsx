import { useState } from "react";
import Picker from "@/components/Picker";
import s from "@/app/dashboard/dashboard.module.css";
import { Days, daysLabel } from "@/lib/days";

function DateFields({ days, onChange }: { days: Days; onChange: (next: Days) => void }) {
  const [draft, setDraft] = useState(days);
  const [shown, setShown] = useState(days);
  if (shown !== days) { setShown(days); setDraft(days); }
  const set = (end: "from" | "to", value: string) => {
    const next = { ...draft, [end]: value };
    setDraft(next);
    if (value < "2000") return; // a medio escribir
    const other = end === "from" ? "to" : "from";
    if (next.from && next.to && next.from > next.to) next[other] = value;
    onChange(next);
  };
  return <>
    <label>Desde<input type="date" value={draft.from} onChange={(e) => set("from", e.target.value)} /></label>
    <label>Hasta<input type="date" value={draft.to} onChange={(e) => set("to", e.target.value)} /></label>
  </>;
}

/** Días del calendario de la planta, con atajos. */
export default function DatesPicker({ days, shortcuts, onChange }: {
  days: Days; shortcuts: { label: string; days: Days }[]; onChange: (next: Days) => void;
}) {
  return (
    <Picker label={daysLabel(days)} name="Fechas" role="group">
      {(close) => (
        <div className={s.dates}>
          <DateFields days={days} onChange={onChange} />
          <div>
            {shortcuts.map((x) => <button key={x.label} type="button" onClick={() => { onChange(x.days); close(); }}>{x.label}</button>)}
          </div>
        </div>
      )}
    </Picker>
  );
}
