"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { Failure, Field, RingScreen, Submit, ring } from "@/components/RingScreen";
import { safeNext } from "@/lib/auth/next-path";

const REASON: Record<string, string> = {
  code_invalid: "Si acabas de confirmar tu correo, entra para continuar.",
  recovery_token_invalid: "El enlace para cambiar la contraseña ya no sirve. Pide uno nuevo.",
};

/** Entrar. Respeta ?next=/ruta y, si ya hay sesión, sigue adelante. */
export default function SignInPage() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    createClientComponentClient().auth.getSession().then(({ data }) => {
      if (data.session?.user) window.location.replace(next);
    });
  }, [next]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error: failed } = await createClientComponentClient().auth.signInWithPassword({ email: email.trim(), password })
      .catch(() => ({ error: { code: "", message: "" } }));
    if (!failed) return window.location.replace(next);
    setLoading(false);
    setError(failed.code === "email_not_confirmed" ? "Confirma tu correo con el enlace que te enviamos y vuelve a entrar."
      : /invalid/i.test(failed.message) ? "El correo o la contraseña no son correctos."
      : "No se ha podido entrar. Inténtalo de nuevo.");
  }

  return (
    <RingScreen note={!error && REASON[params.get("reason") ?? ""]}>
      <Failure>{error}</Failure>
      <form onSubmit={submit}>
        <Field label="Correo" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Contraseña" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Submit disabled={loading}>{loading ? "Entrando…" : "Entrar"}</Submit>
      </form>
      <div className={ring.links}>
        <Link href={`/signup?next=${encodeURIComponent(next)}`}>Crear cuenta</Link>
        <Link href="/reset">Olvidé la contraseña</Link>
      </div>
    </RingScreen>
  );
}
