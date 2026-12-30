// app/invite/[id]/page.tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Failure, RingScreen, ring } from "@/components/RingScreen";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { ROLE_LABEL, type Role } from "@/lib/auth/roles";

type InvitePreview = {
  id: string;
  org_name?: string | null;
  email: string;
  role: Role;
  status: "pending" | "accepted" | "expired" | "cancelled";
  expires_at?: string | null;
};

const expiry = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function InvitePage() {
  const { id } = useParams<{ id: string }>();
  const supabase = getSupabaseBrowserClient();

  const [loading, setLoading] = useState(true);
  const [inv, setInv] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);

  const expired = useMemo(() => {
    if (!inv?.expires_at) return false;
    return new Date(inv.expires_at).getTime() < Date.now();
  }, [inv]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/invitations/${id}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || "No se encontró la invitación.");
      const { data } = await supabase.auth.getSession();
      setSessionEmail(data.session?.user?.email ?? null);
      setInv(j.data as InvitePreview);
    } catch (e: any) {
      setInv(null);
      setError(e?.message || "No se pudo cargar la invitación.");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function changeAccount() {
    await supabase.auth.signOut();
    setSessionEmail(null);
  }

  async function accept() {
    if (!inv) return;
    setAccepting(true);
    setError(null);
    try {
      const res = await fetch(`/api/invitations/${inv.id}/accept`, { method: "POST" });
      const j = await res.json().catch(() => null);
      if (!res.ok) {
        // mensajes simples y claros
        if (res.status === 401) throw new Error("Debes iniciar sesión.");
        if (res.status === 403) throw new Error("Esta invitación no corresponde a tu cuenta.");
        throw new Error(j?.error || "No se pudo aceptar la invitación.");
      }
      window.location.assign("/dashboard");
    } catch (e: any) {
      setError(e?.message || "No se pudo aceptar la invitación.");
      setAccepting(false);
    }
  }

  if (loading) return <RingScreen lap={0} />;
  if (!inv) return (
    <RingScreen title="Invitación no encontrada" note={error}>
      <div className={ring.links}><Link href="/signin">Entrar en LIWA</Link></div>
    </RingScreen>
  );
  const closed = inv.status !== "pending" ? "Esta invitación ya se ha usado o se ha cancelado. Pide una nueva a tu administrador."
    : expired ? "Esta invitación ha caducado. Pide a tu administrador que la renueve." : null;
  const here = encodeURIComponent(`/invite/${inv.id}`);
  const other = sessionEmail && sessionEmail.toLowerCase() !== inv.email.toLowerCase();

  return (
    <RingScreen title={inv.org_name ? `Te invitan a ${inv.org_name}` : "Te invitan a LIWA"} note={closed ?? (other && <>Has entrado como <b>{sessionEmail}</b>.</>)}>
      <dl className={ring.facts}>
        <div><dt>Para</dt><dd>{inv.email}</dd></div>
        <div><dt>Permiso</dt><dd>{ROLE_LABEL[inv.role] ?? inv.role}</dd></div>
        {!closed && inv.expires_at && <div><dt>Caduca</dt><dd>{expiry.format(new Date(inv.expires_at))}</dd></div>}
      </dl>
      <Failure>{error}</Failure>
      {closed ? <div className={ring.links}><Link href="/signin">Entrar en LIWA</Link></div>
        : !sessionEmail ? <>
          <Link href={`/signup?next=${here}&email=${encodeURIComponent(inv.email)}`} className={ring.button}>Crear cuenta</Link>
          <div className={ring.links}><Link href={`/signin?next=${here}`}>Ya tengo cuenta</Link></div>
        </>
        : other ? <button type="button" className={ring.button} onClick={changeAccount}>Cambiar de cuenta</button>
        : <button type="button" className={ring.button} disabled={accepting} onClick={accept}>{accepting ? "Aceptando…" : "Aceptar"}</button>}
    </RingScreen>
  );
}
