"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import s from "./TopNav.module.css";

const LINKS = [
  ["/dashboard", "Dashboard"],
  ["/dashboard/live", "Live"],
  ["/pending", "Pendientes"],
  ["/settings", "Configuración"],
] as const;

/** Menú único de LIWA. Lo usan las pantallas de lib/own-menu. */
export default function TopNav({ current, email }: { current: string; email?: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const from = params.get("from");
  const to = params.get("to");
  const aiHref = from && to ? `/ai?${new URLSearchParams({ from, to })}` : "/ai";

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  useEffect(() => {
    const check = () => setScrolled(window.scrollY > 8);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);

  const signOut = async () => {
    await createClientComponentClient().auth.signOut();
    router.replace("/signin");
  };

  const links = LINKS.map(([href, label]) => (
    <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>
      {label}
    </Link>
  ));

  return (
    <header className={s.bar} data-solid={scrolled || open}>
      <div className={s.inner}>
        <Link href="/dashboard" className={s.logo} aria-label="LIWA">
          <svg viewBox="0 0 66 36" fill="none" stroke="#19c3c3" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 2 6 18 18 34M28 34 38 2M48 2 60 18 48 34" />
          </svg>
          LIWA
        </Link>
        <nav className={s.links} aria-label="Principal">{links}</nav>
        <Link href={aiHref} className={s.ai} aria-label="Preguntar a la IA" title="Preguntar a la IA">
          <span><b>IA</b></span>
        </Link>
        <button type="button" className={s.out} onClick={signOut} title={email ?? undefined}>
          Cerrar sesión
        </button>
        <button type="button" className={s.burger} aria-label={open ? "Cerrar menú" : "Abrir menú"} aria-expanded={open} data-open={open} onClick={() => setOpen(!open)}>
          <i />
          <i />
        </button>
      </div>
      {open && (
        <div className={s.sheet}>
          <nav aria-label="Menú">{links}</nav>
          {email && <p>{email}</p>}
          <button type="button" onClick={signOut}>Cerrar sesión</button>
        </div>
      )}
    </header>
  );
}
