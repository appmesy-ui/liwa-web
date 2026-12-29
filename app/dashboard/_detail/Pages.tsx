import { ReactNode, useState } from "react";
import { nf } from "@/lib/dashboard";
import a from "./detail.module.css";

type Props = { page: number; size: number; total: number; onPage: (page: number) => void };

/** Parte una lista ya cargada en páginas. */
export function usePages<T>(all: T[], size: number): Props & { rows: T[] } {
  const [asked, onPage] = useState(0);
  const page = Math.min(asked, Math.max(0, Math.ceil(all.length / size) - 1));
  return { rows: all.slice(page * size, (page + 1) * size), page, size, total: all.length, onPage };
}

export function Pages({ page, size, total, onPage, children }: Props & { children?: ReactNode }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages === 1 && !children) return null;
  return (
    <div className={a.pages}>
      <span>{nf.format(page * size + 1)} a {nf.format(Math.min(total, (page + 1) * size))} de {nf.format(total)}</span>
      <div>
        {children}
        <select aria-label="Página" value={page} onChange={(e) => onPage(Number(e.target.value))}>
          {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>Página {i + 1} de {pages}</option>)}
        </select>
        <button type="button" className={a.link} disabled={page === 0} onClick={() => onPage(page - 1)}>Anterior</button>
        <button type="button" className={a.link} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Siguiente</button>
      </div>
    </div>
  );
}
