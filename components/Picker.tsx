import { ReactNode, useEffect, useRef, useState } from "react";
import s from "@/app/dashboard/dashboard.module.css";

/** Un texto con flecha que abre un panel. Se cierra al tocar fuera o con Escape. */
export default function Picker({ label, name, role = "menu", children }: {
  label: string; name: string; role?: "menu" | "group"; children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className={s.picker} ref={box}>
      <button type="button" className={s.pick} aria-haspopup={role === "menu" ? "menu" : undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1.5 1.5 6 6l4.5-4.5" /></svg>
      </button>
      {open && <div className={s.menu} role={role} aria-label={name}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

export const Option = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" role="menuitemcheckbox" aria-checked={on} onClick={onClick}>{children}</button>
);
