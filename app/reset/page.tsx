"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Failure, Field, RingScreen, Submit, ring } from "@/components/RingScreen";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export default function ResetPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error: failed } = await getSupabaseBrowserClient().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL || window.location.origin}/auth/callback?type=recovery`,
    });
    setLoading(false);
    if (!failed) setSent(true);
    else setError(failed.status === 429 ? "Espera un momento antes de pedir otro enlace." : "No se ha podido enviar el enlace. Inténtalo de nuevo.");
  }

  const back = <div className={ring.links}><Link href="/signin">Volver</Link></div>;
  if (sent) return (
    <RingScreen title="Mira tu correo" note={<>Si hay una cuenta con <b>{email.trim()}</b>, te llegará un enlace para cambiar la contraseña.</>}>{back}</RingScreen>
  );
  return (
    <RingScreen title="Recuperar contraseña" note="Te enviamos un enlace para cambiarla.">
      <Failure>{error}</Failure>
      <form onSubmit={submit}>
        <Field label="Correo" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Submit disabled={loading}>{loading ? "Enviando…" : "Enviar enlace"}</Submit>
      </form>
      {back}
    </RingScreen>
  );
}
