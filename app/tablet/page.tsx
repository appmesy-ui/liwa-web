import Link from "next/link";
import { cookies } from "next/headers";
import { createServerComponentClient } from "@supabase/auth-helpers-nextjs";
import { Logo } from "./Logo";
import s from "./tablet.module.css";

// Se elige una vez, al colocar la tablet junto a su máquina.
export default async function TabletPicker() {
  const cookieStore = await cookies();
  const supabase = createServerComponentClient({ cookies: () => cookieStore as any });
  const { data, error } = await (supabase as any).schema("liwa").from("machines")
    .select("id, name, code, lines(name), plants(name)").eq("is_active", true).order("name");
  const machines = (data ?? []) as { id: string; name: string; code: string; lines: any; plants: any }[];
  const plants = new Set(machines.map((m) => m.plants?.name));

  return (
    <div className={s.split}>
      <div className={s.side}>
        <Logo />
        <div className={s.middle}>
          <h1 className={s.title}>¿Qué máquina es esta?</h1>
          <p className={s.sub}>Esta tablet se quedará con ella.</p>
        </div>
      </div>
      <div className={`${s.causes} ${s.scroll}`}>
        {machines.map((m) => (
          <Link key={m.id} href={`/tablet/${m.id}`} className={s.cause}>
            {m.name}
            <small>{[plants.size > 1 && m.plants?.name, m.lines?.name].filter(Boolean).join(" · ")}</small>
          </Link>
        ))}
        {!machines.length && (
          <p className={s.sub}>{error ? "No se han podido leer las máquinas." : "Aún no hay máquinas dadas de alta."}</p>
        )}
      </div>
    </div>
  );
}
