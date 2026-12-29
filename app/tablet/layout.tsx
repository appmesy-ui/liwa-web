import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerComponentClient } from "@supabase/auth-helpers-nextjs";
import s from "./tablet.module.css";

const inter = Inter({ subsets: ["latin"], axes: ["opsz"], display: "swap" });

export const metadata: Metadata = {
  title: "Tablet · LIWA",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "LIWA" },
};
export const viewport: Viewport = { themeColor: "#f5f5f7", viewportFit: "cover" };

export default async function TabletLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const supabase = createServerComponentClient({ cookies: () => cookieStore as any });
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) redirect("/signin?next=/tablet");
  return <div className={`${inter.className} ${s.screen}`}>{children}</div>;
}
