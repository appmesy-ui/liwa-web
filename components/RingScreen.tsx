import { CSSProperties, ComponentProps, ReactNode } from "react";
import { font } from "@/lib/font";
import Logo from "./Logo";
import r from "./ring.module.css";

/** Las pantallas de antes de entrar: el anillo del OEE con el formulario dentro. `lap` es la parte recorrida. */
export function RingScreen({ lap = 1, whole = lap === 1, wide, logo = true, title, note, children }: {
  lap?: number; whole?: boolean; wide?: boolean; logo?: boolean; title?: string; note?: ReactNode; children?: ReactNode;
}) {
  return (
    <div className={`${font.className} ${r.screen}`}>
      <div className={r.ring} style={{ "--to": lap } as CSSProperties} data-whole={whole} aria-hidden="true"><i /><i /><i /><i /></div>
      <div className={r.box} data-wide={wide}>
        {logo && <div className={r.logo}><Logo /></div>}
        {title && <h1>{title}</h1>}
        {note && <p className={r.note}>{note}</p>}
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, ...props }: { label: string } & ComponentProps<"input">) => (
  <label className={r.field}><span>{label}</span><input {...props} /></label>
);
export const Submit = (props: ComponentProps<"button">) => <button type="submit" {...props} className={r.button} />;
export const Failure = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className={r.error}>{children}</p> : null);
export { r as ring };
