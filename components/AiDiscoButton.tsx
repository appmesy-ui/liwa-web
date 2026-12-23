"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";

type Props = {
  className?: string;
};

export default function AiDiscoButton({ className = "" }: Props) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const aiHref = sp.get("from") && sp.get("to")
    ? `/ai?from=${sp.get("from")}&to=${sp.get("to")}`
    : "/ai";
  const supabase = createClientComponentClient();
  const [logged, setLogged] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setLogged(Boolean(data?.session));
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      if (!mounted) return;
      setLogged(Boolean(s));
    });
    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe();
    };
  }, [supabase]);

  // Ocultar si no corresponde
  if (pathname?.startsWith("/ai")) return null;
  if (pathname?.startsWith("/signin")) return null;
  if (logged !== true) return null;

  return (
    <Link href={aiHref} title="Abrir LIWA AI" aria-label="Abrir LIWA AI" className={"ui-ai-button " + className}>
      IA
    </Link>
  );
}
