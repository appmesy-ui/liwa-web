import type { CSSProperties } from "react";
import { pct } from "@/lib/dashboard";
import s from "@/app/dashboard/dashboard.module.css";

export default function OeeRing({ value, label, title }: { value: number | null; label?: string; title?: string }) {
  return (
    <div className={s.ring} style={{ "--v": value ?? 0 } as CSSProperties} data-empty={!value} role="img" aria-label={value == null ? "OEE sin datos" : `OEE ${pct(value)} %`}>
      <i className={s.track} />
      <i className={s.start} />
      <i className={s.arc} />
      <i className={s.tip} />
      <div className={s.center}>
        <span>OEE</span>
        <b>{value == null ? "—" : <>{pct(value)}<em>%</em></>}</b>
        {label && <small title={title}>{label}</small>}
      </div>
    </div>
  );
}
