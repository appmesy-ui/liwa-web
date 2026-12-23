"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { getSupabaseBrowserClient } from "../../lib/supabase/client";
import { rememberNext, safeNext } from "../../lib/auth/next-path";

const inputClass =
  "w-full rounded-md bg-slate-800 px-3 py-2 outline-none border border-slate-700 focus:border-sky-600";

export default function SignUpPage() {
  const sp = useSearchParams();
  const supabase = getSupabaseBrowserClient();
  const next = safeNext(sp.get("next"));

  const [email, setEmail] = useState(sp.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) window.location.replace(next);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setLoading(true);
    rememberNext(next); // el enlace del correo vuelve a /auth/callback
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    setLoading(false);

    if (error) {
      setErr(
        error.code === "user_already_exists"
          ? "Ya existe una cuenta con ese email. Inicia sesión."
          : error.code === "weak_password"
          ? "La contraseña es demasiado fácil. Usa al menos 8 caracteres variados."
          : error.code === "signup_disabled"
          ? "La creación de cuentas está desactivada. Pide acceso a tu administrador."
          : "No se pudo crear la cuenta. Inténtalo de nuevo."
      );
      return;
    }
    if (data.session) window.location.replace(next);
    else setSent(true);
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 p-6">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900/90 shadow-2xl backdrop-blur-md p-10 flex flex-col items-center text-center gap-6">
        <div className="flex flex-col items-center">
          <Image src="/liwa-logo.svg" alt="LIWA" width={200} height={60} priority className="mx-auto" />
          <p className="mt-2 text-slate-400 text-xs md:text-sm">Crea tu cuenta para empezar.</p>
        </div>

        {sent ? (
          <div role="status" className="w-full rounded-lg border border-emerald-800 bg-emerald-900/30 p-4 text-emerald-100 text-sm text-left">
            Te hemos enviado un correo a <strong>{email.trim()}</strong>. Ábrelo y confirma tu
            cuenta para continuar. Si ya tenías cuenta, inicia sesión.
          </div>
        ) : (
          <>
            {err && (
              <div role="alert" className="w-full rounded-lg border border-red-800 bg-red-900/30 p-3 text-red-200 text-sm text-left">
                {err}
              </div>
            )}
            <form onSubmit={onSubmit} className="w-full max-w-sm mx-auto text-left">
              <label htmlFor="email" className="block text-sm mb-1">Email</label>
              <input
                id="email" type="email" required autoComplete="username"
                value={email} onChange={(e) => setEmail(e.target.value)}
                className={`mb-4 ${inputClass}`} placeholder="nombre@empresa.com"
              />
              <label htmlFor="password" className="block text-sm mb-1">Contraseña (mínimo 8 caracteres)</label>
              <input
                id="password" type="password" required minLength={8} autoComplete="new-password"
                value={password} onChange={(e) => setPassword(e.target.value)}
                className={`mb-6 ${inputClass}`}
              />
              <button
                type="submit" disabled={loading}
                className="w-full rounded-md bg-sky-500 px-4 py-2 font-medium hover:bg-sky-600 disabled:opacity-60"
              >
                {loading ? "Creando…" : "Crear cuenta"}
              </button>
            </form>
          </>
        )}

        <Link href={`/signin?next=${encodeURIComponent(next)}`} className="text-slate-400 text-sm hover:underline">
          ¿Ya tienes cuenta? Inicia sesión
        </Link>
      </div>
    </main>
  );
}
