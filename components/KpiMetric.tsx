import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export function MetricTrack({ value, label }: { value?: number | null; label: string }) {
  const hasValue = typeof value === "number" && Number.isFinite(value);
  const percent = hasValue ? Math.max(0, Math.min(1, value!)) * 100 : 0;
  return (
    <div className="ui-track" role={hasValue ? "progressbar" : undefined}
      aria-label={hasValue ? label : undefined} aria-valuemin={hasValue ? 0 : undefined}
      aria-valuemax={hasValue ? 100 : undefined} aria-valuenow={hasValue ? Math.round(percent) : undefined}>
      <span style={{ width: percent + "%" }} />
    </div>
  );
}

export default function KpiMetric({ label, value, loading, primary, href }: {
  label: string; value?: number | null; loading?: boolean; primary?: boolean; href?: string;
}) {
  const hasValue = typeof value === "number" && Number.isFinite(value);
  const displayed = loading ? "…" : hasValue ? (Math.max(0, Math.min(1, value!)) * 100).toFixed(1) + "%" : "—";
  const className = "ui-panel ui-metric" + (primary ? " ui-metric-main" : "");
  const content = (
    <>
      <div className="flex items-center justify-between gap-2 ui-metric-label">
        <span>{label}</span>
        {href && <ArrowUpRight size={16} aria-hidden="true" />}
      </div>
      <div className="ui-metric-value">{displayed}</div>
      <MetricTrack value={loading ? null : value} label={label} />
    </>
  );
  return href ? <Link href={href} className={className}>{content}</Link> : <div className={className}>{content}</div>;
}
