"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { LayoutDashboard, Activity, PauseCircle, BarChart3, Settings, Moon, Sun, LogOut } from "lucide-react";
import AiDiscoButton from "./AiDiscoButton";

const items = [
  { href: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/dashboard/live", label: "Live", Icon: Activity },
  { href: "/pending", label: "Pendientes", Icon: PauseCircle },
  { href: "/dashboard/reporting", label: "Informes", Icon: BarChart3 },
  { href: "/settings", label: "Configuración", Icon: Settings },
];

type Props = { orgName?: string; userEmail?: string; fromISO?: string; toISO?: string };
type Theme = "light" | "dark";
const themeKey = "liwa-ui-theme";

export default function AppHeader({}: Props) {
  const pathname = usePathname() || "";
  const router = useRouter();
  const supabase = createClientComponentClient();
  const [isAuthed, setIsAuthed] = useState<boolean | null>(null);
  const [theme, setTheme] = useState<Theme>("light");
  const [themeReady, setThemeReady] = useState(false);
  const modern = pathname === "/dashboard" || pathname === "/dashboard/live";
  const publicPage = ["/signin", "/signup", "/invite"].some((route) => pathname.startsWith(route));

  useEffect(() => {
    try {
      const saved = localStorage.getItem(themeKey);
      if (saved === "dark" || saved === "light") setTheme(saved);
    } catch { /* browser storage may be unavailable */ }
    setThemeReady(true);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (modern && !publicPage && themeReady && isAuthed !== false) {
      root.dataset.liwaModern = "true";
      root.dataset.liwaTheme = theme;
      try { localStorage.setItem(themeKey, theme); } catch { /* optional preference */ }
    } else {
      delete root.dataset.liwaModern;
      delete root.dataset.liwaTheme;
    }
    return () => {
      delete root.dataset.liwaModern;
      delete root.dataset.liwaTheme;
    };
  }, [modern, publicPage, theme, themeReady, isAuthed]);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) setIsAuthed(!!data.session?.user);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setIsAuthed(!!session?.user);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  if (publicPage) return null;

  const active = (href: string) => {
    if (href === "/dashboard") {
      return pathname === href || (pathname.startsWith("/dashboard/") &&
        !pathname.startsWith("/dashboard/live") && !pathname.startsWith("/dashboard/reporting"));
    }
    return pathname === href || pathname.startsWith(href + "/");
  };
  const logout = async () => {
    await supabase.auth.signOut();
    router.replace("/signin");
  };

  return (
    <header className="liwa-nav">
      <div className="liwa-nav-inner">
        <Link href="/dashboard" aria-label="LIWA · Dashboard" className="liwa-brand">
          <Image className="liwa-logo-dark" src="/liwa-logo.svg" alt="LIWA" width={104} height={42} priority />
          <Image className="liwa-logo-light" src="/liwa-logo-light.svg" alt="LIWA" width={104} height={42} priority />
        </Link>
        {isAuthed === false ? (
          <Link className="ui-button" href={"/signin?next=" + encodeURIComponent(pathname || "/dashboard")}>Iniciar sesión</Link>
        ) : (
          <>
            <nav className="liwa-nav-links" aria-label="Navegación principal">
              {items.map(({ href, label, Icon }) => (
                <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className="liwa-nav-link">
                  <Icon size={17} aria-hidden="true" /><span>{label}</span>
                </Link>
              ))}
            </nav>
            <div className="liwa-nav-actions">
              <AiDiscoButton />
              {modern && (
                <button className="ui-icon-button" type="button" onClick={() => setTheme(t => t === "light" ? "dark" : "light")}
                  aria-label={theme === "light" ? "Activar modo oscuro" : "Activar modo claro"}
                  title={theme === "light" ? "Modo oscuro" : "Modo claro"}>
                  {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
                </button>
              )}
              <button className="ui-icon-button" type="button" onClick={logout} title="Cerrar sesión" aria-label="Cerrar sesión">
                <LogOut size={18} />
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
