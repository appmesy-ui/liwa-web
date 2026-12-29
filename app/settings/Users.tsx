import { useCallback, useEffect, useState } from "react";
import s from "@/app/dashboard/dashboard.module.css";
import { day } from "@/app/dashboard/_detail/format";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/auth/roles";
import { Card, Chips, Dialog, Field, Form, Row, Switch, api, useAction } from "./parts";
import c from "./settings.module.css";

type Invitation = { id: string; email: string; role: Role; status?: "pending" | "accepted" | "expired" | "cancelled" | null; created_at?: string | null; expires_at?: string | null };
type Member = { user_id: string; email: string; role: Role; status: "active" | "disabled"; joined_at: string | null };

const STATUS = { pending: "Pendiente", accepted: "Aceptada", expired: "Caducada", cancelled: "Cancelada" };
const CAN: Record<Role, string> = { admin: "Ve los datos, clasifica paros y configura la planta y los usuarios.", operario: "Ve los datos y clasifica paros.", viewer: "Solo ve los datos." };
const statusOf = (i: Invitation) => {
  const status = i.status ?? "pending";
  return status === "pending" && i.expires_at && Date.parse(i.expires_at) <= Date.now() ? "expired" : status;
};
const roles = ROLES.map((r) => [r, ROLE_LABEL[r]] as [Role, string]);

function Invite({ onClose, onDone }: { onClose: () => void; onDone: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const { busy, error, run } = useAction();
  return (
    <Dialog title="Invitar" onClose={onClose}>
      <Form error={error} busy={busy} save="Crear invitación" onSubmit={() => run(async () => {
        await api("/api/invitations", "POST", { email: email.trim(), role });
        onDone(email.trim());
      })}>
        <Field label="Correo"><input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Chips<Role> label="Permiso" options={roles} on={(r) => r === role} onPick={(r) => setRole(r)} />
        <p className={c.hint}>{CAN[role]}</p>
      </Form>
    </Dialog>
  );
}

export function Users() {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [manage, setManage] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();

  const load = useCallback(async () => {
    try {
      const j = await api("/api/invitations");
      setMembers(j.members ?? []);
      setInvitations(j.invitations ?? []);
      setManage(j.can_manage === true);
    } catch (e: any) {
      setError(e.message);
    }
  }, [setError]);
  useEffect(() => { load(); }, [load]);

  const change = (text: string, url: string, method: string, body?: object) => {
    setMessage(null);
    run(async () => {
      await api(url, method, body);
      setMessage(text);
      await load();
    });
  };
  const copy = async (id: string) => {
    const url = `${window.location.origin}/invite/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setMessage(url); // sin permiso de portapapeles, para copiarlo a mano
    }
  };

  return (
    <>
      <Card title="Usuarios" error={error} action={manage && <button type="button" className={s.solid} onClick={() => setInviting(true)}>Invitar</button>}>
        {message && <p role="status" className={c.done}>{message}</p>}
        {members && !manage && !error && <p className={c.empty}>Solo un administrador puede invitar y cambiar permisos.</p>}
        <ul>
          {members?.map((m) => (
            <Row key={m.user_id} name={m.email || "—"} off={m.status !== "active"} detail={m.joined_at && `Desde el ${day(m.joined_at)}`}
              actions={manage
                ? <select className={c.role} aria-label={`Permiso de ${m.email}`} value={m.role} disabled={busy}
                    onChange={(e) => change("Permiso cambiado.", `/api/org-members/${m.user_id}`, "PATCH", { role: e.target.value })}>
                    {roles.map(([r, name]) => <option key={r} value={r}>{name}</option>)}
                  </select>
                : <span className={c.soft}>{ROLE_LABEL[m.role]}</span>}
              toggle={manage && <Switch aria-label={`${m.email}, activo`} checked={m.status === "active"} disabled={busy}
                onChange={() => change(m.status === "active" ? "Acceso quitado." : "Acceso devuelto.", `/api/org-members/${m.user_id}`, "PATCH", { status: m.status === "active" ? "disabled" : "active" })} />} />
          ))}
        </ul>
      </Card>
      {invitations.length > 0 && (
        <Card title="Invitaciones">
          <ul>
            {invitations.map((i) => {
              const status = statusOf(i);
              const open = !i.status || i.status === "pending";
              return (
                <Row key={i.id} name={i.email} off={status !== "pending"}
                  detail={[ROLE_LABEL[i.role], STATUS[status], i.created_at && day(i.created_at)].filter(Boolean).join(" · ")}
                  actions={open && <>
                    <button type="button" className={c.link} onClick={() => copy(i.id)}>{copied === i.id ? "Copiado" : "Copiar enlace"}</button>
                    <button type="button" className={c.link} title="48 horas más" disabled={busy} onClick={() => change("Renovada 48 horas. El enlace es el mismo.", `/api/invitations/${i.id}/resend`, "POST")}>Renovar</button>
                    <button type="button" className={c.remove} disabled={busy} onClick={() => change("Invitación cancelada.", `/api/invitations/${i.id}`, "PATCH", { status: "cancelled" })}>Cancelar</button>
                  </>} />
              );
            })}
          </ul>
        </Card>
      )}
      {inviting && <Invite onClose={() => setInviting(false)} onDone={(email) => {
        setInviting(false);
        setMessage(`Invitación creada para ${email}. Copia el enlace de abajo y envíaselo: caduca en 48 horas.`);
        load();
      }} />}
    </>
  );
}
