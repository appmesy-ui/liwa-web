import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerComponentClient } from "@supabase/auth-helpers-nextjs";
import { font } from "@/lib/font";
import s from "./tablet.module.css";

export const metadata: Metadata = {
  title: "Tablet · LIWA",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "LIWA" },
};
export const viewport: Viewport = { themeColor: "#070a12", viewportFit: "cover" };

export default async function TabletLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const supabase = createServerComponentClient({ cookies: () => cookieStore as any });
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) redirect("/signin?next=/tablet");
  return <div className={`${font.className} ${s.screen}`}>{children}</div>;
}
