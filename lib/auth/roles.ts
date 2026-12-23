// Roles que ve el administrador. "operario" es un miembro de lectura que además
// puede registrar y clasificar paros en las plantas de su empresa.
export const ROLES = ["admin", "operario", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrador",
  operario: "Operario",
  viewer: "Solo lectura",
};

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && (ROLES as readonly string[]).includes(value);
