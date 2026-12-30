"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { Failure, Field, RingScreen, Submit, ring } from "@/components/RingScreen";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { rememberNext, safeNext } from "@/lib/auth/next-path";

const PROBLEM: Record<string, string> = {
  user_already_exists: "Ya existe una cuenta con ese correo.",
  weak_password: "La contraseña es demasiado fácil. Usa al menos 8 caracteres variados.",
  signup_disabled: "No se pueden crear cuentas ahora. Pide acceso a tu administrador.",
};

export default function SignUpPage() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    getSupabaseBrowserClient().auth.getSession().then(({ data }) => {
      if (data.session) window.location.replace(next);
    });
  }, [next]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    rememberNext(next); // el enlace del correo vuelve a /auth/callback
    const { data, error: failed } = await getSupabaseBrowserClient().auth.signUp({
      email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (data.session) return window.location.replace(next);
    setLoading(false);
    if (failed) setError(PROBLEM[failed.code ?? ""] ?? "No se ha podido crear la cuenta. Inténtalo de nuevo.");
    else setSent(true);
  }

  const signin = <div className={ring.links}><Link href={`/signin?next=${encodeURIComponent(next)}`}>Ya tengo cuenta</Link></div>;
  if (sent) return (
    <RingScreen lap={0.12} title="Mira tu correo" note={<>Abre el enlace que hemos enviado a <b>{email.trim()}</b>.</>}>{signin}</RingScreen>
  );
  return (
    <RingScreen lap={0.02} title="Crea tu cuenta">
      <Failure>{error}</Failure>
      <form onSubmit={submit}>
        <Field label="Correo" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Contraseña, mínimo 8 caracteres" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Submit disabled={loading}>{loading ? "Creando…" : "Continuar"}</Submit>
      </form>
      {signin}
    </RingScreen>
  );
}
