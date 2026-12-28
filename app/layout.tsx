// app/layout.tsx
export const dynamic = "force-dynamic";
export const revalidate = false;

import "./globals.css";
import type { Metadata, Viewport } from "next";
import AppHeader from "../components/AppHeader";
import { cookies } from "next/headers";
import { createServerComponentClient } from "@supabase/auth-helpers-nextjs";

export const metadata: Metadata = {
  title: "LIWA",
  description: "Operaciones con LIWA",
  manifest: "/manifest.webmanifest",
  icons: { icon: { url: "/icon.svg", type: "image/svg+xml" }, apple: "/apple-touch-icon.png" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "LIWA",
  },
};

export const viewport: Viewport = {
  themeColor: "#0ea5b7",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // ✅ Solo mostramos el header si hay sesión
  const cookieStore = await cookies();
  const supabase = createServerComponentClient({ cookies: () => cookieStore as any });
  const {
    data: { session },
  } = await supabase.auth.getSession();

  return (
    <html lang="es" className="h-full bg-slate-950">
      <body className="min-h-screen h-full bg-slate-950 text-slate-100 antialiased">
        {session ? <AppHeader /> : null}
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
