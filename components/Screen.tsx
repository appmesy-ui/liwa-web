import { ReactNode, useEffect, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import TopNav from "@/components/TopNav";
import s from "@/app/dashboard/dashboard.module.css";
import { font } from "@/lib/font";

/** Marco común: fondo, menú y margen. */
export default function Screen({ current, className = "", children }: { current: string; className?: string; children: ReactNode }) {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    createClientComponentClient().auth.getSession()
      .then(({ data }) => setEmail(data.session?.user?.email ?? null))
      .catch(() => {});
  }, []);
  return (
    <div className={`${font.className} ${s.screen} ${className}`} data-full-bleed>
      <TopNav current={current} email={email} />
      <div className={s.main}>{children}</div>
    </div>
  );
}
