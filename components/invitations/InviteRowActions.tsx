"use client";

import { useState } from "react";

type Props = {
  id: string;                       // invitation.id (UUID)
  onResend?: (id: string) => void;  // da 48 h más a la invitación
  onCancel?: (id: string) => void;  // cancela la invitación
};

export default function InviteRowActions({ id, onResend, onCancel }: Props) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    const url = `${window.location.origin}/invite/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Sin permiso de portapapeles: se muestra para copiarlo a mano.
      window.prompt("Copia el enlace de invitación:", url);
    }
  }

  return (
    <div className="flex items-center justify-end gap-3 text-sm">
      <button type="button" onClick={copy} className="text-emerald-300 hover:underline">
        {copied ? "Copiado" : "Copiar enlace"}
      </button>
      <button
        type="button"
        onClick={() => onResend?.(id)}
        className="text-sky-300 hover:underline"
        title="Dar 48 horas más a la invitación"
      >
        Renovar
      </button>
      <button type="button" onClick={() => onCancel?.(id)} className="text-red-300 hover:underline">
        Cancelar
      </button>
    </div>
  );
}
