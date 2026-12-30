import Picker, { Option } from "@/components/Picker";
import s from "@/app/dashboard/dashboard.module.css";

/** Elegir líneas. Sin ninguna marcada se ven todas. */
export default function LinePicker({ codes, selected, onChange }: { codes: string[]; selected: string[]; onChange: (next: string[]) => void }) {
  if (!codes.length) return null;
  if (codes.length === 1) return <span className={s.soft}>Línea {codes[0]}</span>;

  const label = !selected.length ? "Todas las líneas" : selected.length > 3 ? `${selected.length} líneas` : selected.join(", ");
  const toggle = (code: string) => {
    const next = selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code].sort();
    onChange(next.length === codes.length ? [] : next);
  };
  return (
    <Picker label={label} name="Líneas">
      {() => <>
        <Option on={!selected.length} onClick={() => onChange([])}>Todas las líneas</Option>
        {codes.map((code) => <Option key={code} on={selected.includes(code)} onClick={() => toggle(code)}>{code}</Option>)}
      </>}
    </Picker>
  );
}
