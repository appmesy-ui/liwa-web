// app/onboarding/page.tsx
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";
import { Failure, Field, RingScreen, Submit, ring } from "@/components/RingScreen";
import { friendly } from "@/lib/friendly";
import { hoursLabel, shiftMinutes } from "@/lib/settings";

const sb = createClientComponentClient() as any;

/* ── tipos ── */
type Machine = { code: string; name: string; ideal_cycle_s: string };

const NO_MACHINE: Machine = { code: "", name: "", ideal_cycle_s: "" };

/** Zonas para elegir: primero la del navegador y las de los países donde trabajamos. */
function timezoneOptions() {
  const common = ["Europe/Madrid", "Atlantic/Canary", "America/Panama", "America/Caracas"];
  const all = (Intl as any).supportedValuesOf?.("timeZone") ?? [];
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return Array.from(new Set<string>([own, ...common, ...all].filter(Boolean)));
}

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [plantId, setPlantId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [access, setAccess] = useState<"loading" | "new" | "admin" | "member">("loading");

  // Empresa y planta
  const [orgName, setOrgName] = useState("");
  const [plantName, setPlantName] = useState("");
  const [timezone, setTimezone] = useState("");
  const [zones, setZones] = useState<string[]>([]);

  // Step 1 — Línea
  const [lineCode, setLineCode] = useState("");
  const [lineName, setLineName] = useState("");
  const [lineId, setLineId] = useState<string | null>(null);

  // Step 2 — Máquinas
  const [machines, setMachines] = useState<Machine[]>([NO_MACHINE]);

  // Step 3 — Turno
  const [shiftName, setShiftName] = useState("Turno mañana");
  const [shiftCode, setShiftCode] = useState("T1");
  const [shiftStart, setShiftStart] = useState("06:00");
  const [shiftEnd, setShiftEnd] = useState("14:00");

  /* Obtener org y plant del usuario */
  useEffect(() => {
    (async () => {
      const { data: userRes } = await sb.auth.getUser();
      if (!userRes?.user) { router.replace("/signin"); return; }

      const { data: memberships, error } = await sb
        .schema("liwa")
        .from("org_members")
        .select("org_id, role")
        .eq("user_id", userRes.user.id)
        .eq("status", "active")
        .limit(1);
      if (error) { setErr("No se pudo cargar tu cuenta. Recarga la página."); return; }

      const all = timezoneOptions();
      setZones(all);
      setTimezone(all[0]);
      const oid = memberships?.[0]?.org_id ?? null;
      if (!oid) { setAccess("new"); return; }
      setOrgId(oid);
      if (memberships[0].role !== "admin") { setAccess("member"); return; }
      setAccess("admin");

      // Obtener la primera planta
      const { data: plants } = await sb
        .schema("liwa")
        .from("plants")
        .select("id")
        .eq("org_id", oid)
        .limit(1);
      setPlantId(plants?.[0]?.id ?? null);
      if (plants?.[0]) setStep(1);
    })();
  }, []);

  /* ── Step 0: crear empresa y planta ── */
  async function saveCompanyAndNext() {
    if ((access === "new" && !orgName.trim()) || !plantName.trim() || !timezone) {
      setErr("Completa todos los campos y elige la zona horaria."); return;
    }
    setSaving(true); setErr(null);
    // Empresa nueva: la base crea empresa, administrador y planta en una sola operación.
    const { data, error } = access === "new"
      ? await sb.schema("liwa").rpc("create_org_with_plant", {
          p_org_name: orgName, p_plant_name: plantName, p_timezone: timezone,
        }).single()
      : await sb.schema("liwa").from("plants")
          .insert({ org_id: orgId, name: plantName.trim(), timezone })
          .select("org_id, plant_id:id").single();
    setSaving(false);
    if (error) {
      setErr(error.code === "P0001" ? error.message : "No se pudo crear la empresa. Inténtalo de nuevo.");
      return;
    }
    setOrgId(data.org_id);
    setPlantId(data.plant_id);
    setAccess("admin");
    setStep(1);
  }

  /* ── Step 1: crear línea ── */
  async function saveLineAndNext() {
    if (!lineCode.trim() || !lineName.trim()) { setErr("Completa código y nombre de la línea"); return; }
    if (!orgId || !plantId) { setErr("No se encontró organización o planta"); return; }
    setSaving(true); setErr(null);

    const { data, error } = await sb.schema("liwa").from("lines").insert({
      org_id: orgId,
      plant_id: plantId,
      code: lineCode.trim().toUpperCase(),
      name: lineName.trim(),
      is_active: true,
    }).select().single();

    setSaving(false);
    if (error) {
      setErr(friendly(error));
      return;
    }
    setLineId(data.id);
    setStep(2);
  }

  /* ── Step 2: crear máquinas ── */
  function updateMachine(i: number, field: keyof Machine, value: string) {
    setMachines(prev => prev.map((m, idx) => idx === i ? { ...m, [field]: value } : m));
  }

  async function saveMachinesAndNext() {
    const valid = machines.filter(m => m.code.trim() && m.name.trim());
    if (machines.some(m => !m.code.trim() !== !m.name.trim())) { setErr("Escribe el nombre y el código de cada máquina."); return; }
    if (valid.length === 0) { setErr(null); setStep(3); return; }
    const cycle = (m: Machine) => Number(m.ideal_cycle_s.replace(",", "."));
    if (valid.some(m => m.ideal_cycle_s.trim() && !(cycle(m) > 0))) { setErr("El ciclo ideal debe ser mayor que 0."); return; }
    if (!orgId || !lineId) { setErr("Falta línea creada"); return; }
    setSaving(true); setErr(null);

    const rows = valid.map(m => ({
      org_id: orgId,
      line_id: lineId,
      code: m.code.trim().toUpperCase(),
      name: m.name.trim(),
      ideal_cycle_s: m.ideal_cycle_s.trim() ? cycle(m) : null,
      is_active: true,
    }));

    const { error } = await sb.schema("liwa").from("machines").insert(rows);
    setSaving(false);
    if (error) { setErr(friendly(error)); return; }
    setStep(3);
  }

  /* ── Step 3: crear turno ── */
  async function saveShiftAndNext() {
    if (!shiftCode.trim() || !shiftName.trim()) { setErr("Completa código y nombre del turno"); return; }
    if (!shiftMinutes(shiftStart, shiftEnd)) { setErr("El turno no puede empezar y terminar a la misma hora."); return; }
    if (!orgId) { setErr("No se encontró la empresa."); return; }
    setSaving(true); setErr(null);

    const { data, error } = await sb.schema("liwa").from("shift_templates").insert({
      org_id: orgId,
      plant_id: plantId,
      code: shiftCode.trim().toUpperCase(),
      name: shiftName.trim(),
      starts_at: `${shiftStart}:00`,
      ends_at: `${shiftEnd}:00`,
      is_active: true,
    }).select("id").single();

    if (error) {
      setSaving(false);
      setErr(friendly(error));
      return;
    }

    // Asignar la línea al turno y abrir el de hoy: sin él, LIWA rechaza la producción.
    if (lineId) {
      const res = await fetch(`/api/shifts/templates/${data.id}/lines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineIds: [lineId], openToday: true }),
      }).catch(() => null);
      if (!res?.ok) setErr("El turno se ha creado, pero no se pudo asignar a la línea. Hazlo en Configuración, en Calendario.");
    }
    setSaving(false);
    setStep(4);
  }

  if (access === "loading") return <RingScreen lap={0} note={err} />;
  if (access === "member") return (
    <RingScreen title="Falta configurar la planta" note="Pide a un administrador de tu empresa que cree las líneas.">
      <div className={ring.links}><Link href="/dashboard">Volver a mirar</Link></div>
    </RingScreen>
  );
  if (step === 4) return (
    <RingScreen logo={false} title="Tu planta está lista" note={err}>
      <Link href="/dashboard" className={ring.button}>Ir al Dashboard</Link>
      <div className={ring.links}><Link href="/settings">Seguir en Configuración</Link></div>
    </RingScreen>
  );

  const [title, save] = [
    ["Tu empresa", saveCompanyAndNext], ["Tu línea", saveLineAndNext], ["Tus máquinas", saveMachinesAndNext], ["Tu turno", saveShiftAndNext],
  ][step] as [string, () => Promise<void>];
  const minutes = shiftStart && shiftEnd ? shiftMinutes(shiftStart, shiftEnd) : 0;

  return (
    <RingScreen lap={(step + 1) / 4} whole={false} wide={step === 2} logo={false} title={title} note={`Paso ${step + 1} de 4`}>
      <Failure>{err}</Failure>
      <form key={step} onSubmit={(e) => { e.preventDefault(); save(); }}>
        {step === 0 && <>
          {access === "new" && <Field label="Empresa" autoFocus required value={orgName} onChange={(e) => setOrgName(e.target.value)} />}
          <Field label="Planta" required placeholder="Planta principal" value={plantName} onChange={(e) => setPlantName(e.target.value)} />
          <label className={ring.field}>
            <span>Zona horaria</span>
            <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
            </select>
          </label>
        </>}
        {step === 1 && (
          <div className={ring.two}>
            <Field label="Nombre" autoFocus required placeholder="Envasado" value={lineName} onChange={(e) => setLineName(e.target.value)} />
            <Field label="Código" required placeholder="L1" value={lineCode} onChange={(e) => setLineCode(e.target.value)} />
          </div>
        )}
        {step === 2 && <>
          <div className={ring.machines}>
            <div><span>Nombre</span><span>Código</span><span>Ciclo, s</span></div>
            {machines.map((m, i) => (
              <div key={i}>
                <input aria-label={`Nombre de la máquina ${i + 1}`} autoFocus={i === machines.length - 1} placeholder={i ? "" : "Llenadora"} value={m.name} onChange={(e) => updateMachine(i, "name", e.target.value)} />
                <input aria-label={`Código de la máquina ${i + 1}`} placeholder={i ? "" : "LLE"} value={m.code} onChange={(e) => updateMachine(i, "code", e.target.value)} />
                <input aria-label={`Ciclo ideal de la máquina ${i + 1}`} inputMode="decimal" placeholder={i ? "" : "0,3"} value={m.ideal_cycle_s} onChange={(e) => updateMachine(i, "ideal_cycle_s", e.target.value)} />
              </div>
            ))}
          </div>
          <div className={ring.links}><button type="button" onClick={() => setMachines([...machines, NO_MACHINE])}>Añadir otra</button></div>
        </>}
        {step === 3 && <>
          <div className={ring.two}>
            <Field label="Nombre" required value={shiftName} onChange={(e) => setShiftName(e.target.value)} />
            <Field label="Código" required value={shiftCode} onChange={(e) => setShiftCode(e.target.value)} />
          </div>
          <div className={ring.half}>
            <Field label="Empieza" type="time" required value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} />
            <Field label="Termina" type="time" required value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} />
          </div>
          {minutes > 0 && <p className={ring.note}>{hoursLabel(minutes)}{shiftEnd < shiftStart && ", termina al día siguiente"}</p>}
        </>}
        <Submit disabled={saving}>{saving ? "Guardando…" : step === 3 ? "Terminar" : "Siguiente"}</Submit>
      </form>
      {step === 0 && access === "new" && <p className={ring.note}>Si te han invitado a una empresa, abre el enlace de la invitación.</p>}
      {step > 1 && <div className={ring.links}><button type="button" onClick={() => { setErr(null); setStep(step + 1); }}>Saltar</button></div>}
    </RingScreen>
  );
}
