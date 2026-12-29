import { clock, day, moment } from "./format";
import { isLong } from "@/lib/production-detail";
import a from "./detail.module.css";

/** Horas del rango en la hora de la planta; en rangos largos, días. */
export default function Axis({ from, to, zone }: { from: string; to: string; zone?: string | null }) {
  const start = Date.parse(from);
  const length = Date.parse(to) - start;
  const long = isLong(length / 1000);
  return (
    <div className={a.axis}>
      {[0, 1, 2, 3, 4].map((i) => {
        const t = start + (i / 4) * length;
        return <span key={i}>{long ? day(t, zone) : i === 0 || i === 2 ? moment(t, zone) : clock(t, zone)}</span>;
      })}
    </div>
  );
}
