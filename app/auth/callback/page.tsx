"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { Failure, Field, RingScreen, Submit } from "@/components/RingScreen";
import { takeNext } from "@/lib/auth/next-path";

export default function AuthCallbackPage() {
  const router = useRouter();
  const supabase = createClientComponentClient();

  const [stage, setStage] = useState<"checking" | "recovery">("checking");
  const [pwd, setPwd] = useState("");
  const [pwd2, setPwd2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const navigated = useRef(false);
  const safeReplace = (path: string) => {
    if (navigated.current) return;
    navigated.current = true;
    router.replace(path);
  };

  useEffect(() => {
    let mounted = true;

    const getParams = () => {
      const href = typeof window !== "undefined" ? window.location.href : "http://localhost";
      const url = new URL(href);
      const q = url.searchParams;
      const hash = url.hash || "";
      const h = new URLSearchParams(hash.replace(/^#/, ""));
      const get = (k: string) => q.get(k) || h.get(k);
      return { type: get("type"), token_hash: get("token_hash"), code: get("code") };
    };

    (async () => {
      const { type, token_hash, code } = getParams();

      // Recovery con token_hash (desde email)
      if (type === "recovery" && token_hash) {
        const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash } as any);
        if (error) { safeReplace("/signin?reason=recovery_token_invalid"); return; }
        if (mounted) setStage("recovery");
        return;
      }

      // Magic link / OAuth ?code=
      if (code) {
        // El cliente puede haber canjeado ya el código al arrancar; solo sirve una vez.
        let { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          ({ data: { session } } = await supabase.auth.exchangeCodeForSession(code));
        }
        if (!session) {
          safeReplace(type === "recovery" ? "/signin?reason=recovery_token_invalid" : "/signin?reason=code_invalid");
          return;
        }
        if (type === "recovery") { if (mounted) setStage("recovery"); return; }
        // Carga completa para que la cabecera vea la sesión.
        window.location.replace(takeNext());
        return;
      }

      // Sin tokens → decide
      const { data } = await supabase.auth.getSession();
      if (data.session) safeReplace("/dashboard");
      else safeReplace("/signin");
    })();

    return () => { mounted = false; };
  }, [router, supabase]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (pwd !== pwd2) return setError("Las dos contraseñas no son iguales.");
    setError(null);
    setSaving(true);
    const { error: failed } = await supabase.auth.updateUser({ password: pwd });
    if (!failed) return window.location.replace("/dashboard"); // el enlace ya abrió la sesión
    setSaving(false);
    setError(failed.code === "same_password" ? "Elige una contraseña distinta de la anterior."
      : failed.code === "weak_password" ? "La contraseña es demasiado fácil. Usa al menos 8 caracteres variados."
      : "No se ha podido cambiar la contraseña. Inténtalo de nuevo.");
  }

  if (stage === "checking") return <RingScreen lap={0} note="Abriendo el enlace…" />;
  return (
    <RingScreen title="Nueva contraseña">
      <Failure>{error}</Failure>
      <form onSubmit={save}>
        <Field label="Contraseña, mínimo 8 caracteres" type="password" required minLength={8} autoComplete="new-password" value={pwd} onChange={(e) => setPwd(e.target.value)} />
        <Field label="Repítela" type="password" required autoComplete="new-password" value={pwd2} onChange={(e) => setPwd2(e.target.value)} />
        <Submit disabled={saving}>{saving ? "Guardando…" : "Guardar"}</Submit>
      </form>
    </RingScreen>
  );
}
