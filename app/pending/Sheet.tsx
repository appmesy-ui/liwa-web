import { ReactNode, useEffect, useRef } from "react";
import p from "./pending.module.css";

/** En el móvil, el paro se abre desde abajo. */
export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = before; };
  }, []);
  return (
    <dialog ref={dialog} className={`${p.sheet} ${p.stop}`} aria-label="Clasificar paro" onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <button type="button" className={p.handle} aria-label="Cerrar" onClick={() => dialog.current?.close()} />
      {children}
    </dialog>
  );
}
