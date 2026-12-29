// app/settings/page.tsx
"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import Screen from "@/components/Screen";
import s from "@/app/dashboard/dashboard.module.css";
import { Calendar } from "./Calendar";
import { Causes } from "./Causes";
import { Lines } from "./Lines";
import { Machines } from "./Machines";
import { Shifts } from "./Shifts";
import { Users } from "./Users";
import { Org, db } from "./parts";
import c from "./settings.module.css";

const TABS = {
  lines: ["Líneas", Lines], machines: ["Máquinas", Machines], shifts: ["Turnos", Shifts],
  calendar: ["Calendario", Calendar], taxonomy: ["Causas", Causes], users: ["Usuarios", Users],
} as const;
type Tab = keyof typeof TABS;

async function loadOrg(): Promise<Org> {
  const { data: { user } } = await createClientComponentClient().auth.getUser();
  if (!user) throw new Error("Inicia sesión otra vez.");
  const { data: member, error } = await db().from("org_members").select("org_id")
    .eq("user_id", user.id).eq("status", "active").limit(1).maybeSingle();
  if (error) throw error;
  if (!member) throw new Error("Tu usuario no pertenece a ninguna empresa.");
  const { data: plants, error: failed } = await db().from("plants").select("id, name, timezone").eq("org_id", member.org_id).order("name");
  if (failed) throw failed;
  return { id: member.org_id, plants: plants ?? [] };
}

export default function SettingsPage() {
  const asked = useSearchParams().get("tab") as Tab;
  const tab = asked in TABS ? asked : "lines";
  const Section = TABS[tab][1];
  const [org, setOrg] = useState<Org | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => { loadOrg().then(setOrg).catch((e) => setError(e?.message ?? "No se ha podido leer tu empresa.")); }, []);
  // En el móvil las secciones van en una fila: la elegida se lleva a la vista.
  useEffect(() => {
    const on = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (on) nav.current!.scrollLeft = on.offsetLeft - 60;
  }, [tab]);

  return (
    <Screen current="/settings" className={c.screen}>
      <div className={s.top}>
        <div className={s.place}>
          <h1>Configuración</h1>
          {org?.plants.length === 1 && <span className={s.soft}>{org.plants[0].name}</span>}
        </div>
      </div>
      <div className={c.layout}>
        <nav ref={nav} className={c.nav} aria-label="Secciones">
          {(Object.keys(TABS) as Tab[]).map((k) => (
            <Link key={k} href={`/settings?tab=${k}`} scroll={false} aria-current={k === tab ? "page" : undefined}>{TABS[k][0]}</Link>
          ))}
        </nav>
        <div className={c.section}>
          {error && <p role="alert" className={`${c.card} ${c.error}`}>{error}</p>}
          {org && <Section key={tab} org={org} onPlants={(plants) => setOrg({ ...org, plants })} />}
        </div>
      </div>
    </Screen>
  );
}
