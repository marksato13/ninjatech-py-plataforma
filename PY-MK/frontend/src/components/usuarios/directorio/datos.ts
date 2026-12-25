import { useQueryClient } from "@tanstack/react-query";

import type { DashboardUser, updateUser } from "@/lib/api";
import { JOB_TITLE_OPTIONS } from "@/lib/constants";
import { QK } from "@/lib/query-keys";

export const ROLES = [
  { value: "super_admin", label: "Super Admin", group: "Super Admins" },
  { value: "admin", label: "Admin", group: "Administradores" },
  { value: "collaborator", label: "Carnalito", group: "Carnalitos" },
  { value: "client", label: "Cliente", group: "Clientes" },
  { value: "partner", label: "Aliado", group: "Aliados" },
];
// Ver aliados en el directorio no permite convertir a nadie en aliado al editar.
export const ROLES_ASIGNABLES = ROLES.filter((r) => r.value !== "partner");

const rolDe = (u: DashboardUser) => u.role_code?.toLowerCase() ?? "";

/** Los roles conocidos y, al final, cualquiera nuevo: una cuenta nunca desaparece de la lista. */
export function gruposDe(usuarios: DashboardUser[]) {
  const conocidos = ROLES.map((r) => r.value);
  const otros = [...new Set(usuarios.map(rolDe))].filter((r) => !conocidos.includes(r));
  return [...ROLES, ...otros.map((r) => ({ value: r, label: r || "Sin rol", group: r || "Sin rol" }))]
    .map((r) => ({ ...r, usuarios: usuarios.filter((u) => rolDe(u) === r.value) }));
}

export const SIN_FILTROS = {
  buscar: "", rol: "", estado: "", creadoDesde: "", creadoHasta: "", actualizadoDesde: "", actualizadoHasta: "",
};
export type FiltrosUsuarios = typeof SIN_FILTROS;

const enLima = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" });

/** El día en Lima, como lo escribe un campo de fecha. El servidor manda UTC sin zona. */
export function diaEnLima(iso: string | null | undefined): string {
  if (!iso) return "";
  const instante = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(instante.getTime()) ? "" : enLima.format(instante);
}

function entre(iso: string | null | undefined, desde: string, hasta: string): boolean {
  if (!desde && !hasta) return true;
  const dia = diaEnLima(iso);
  return Boolean(dia) && (!desde || dia >= desde) && (!hasta || dia <= hasta);
}

export function filtrar(usuarios: DashboardUser[], f: FiltrosUsuarios): DashboardUser[] {
  const buscado = f.buscar.trim().toLocaleLowerCase("es");
  return usuarios.filter((u) => {
    const rol = ROLES.find((r) => r.value === rolDe(u));
    return (!f.rol || rolDe(u) === f.rol)
      && (!f.estado || u.is_active === (f.estado === "active"))
      && (!buscado || [u.full_name, u.email, u.job_title, rolDe(u), rol?.label, rol?.group]
        .some((v) => v?.toLocaleLowerCase("es").includes(buscado)))
      && entre(u.created_at, f.creadoDesde, f.creadoHasta)
      && entre(u.updated_at, f.actualizadoDesde, f.actualizadoHasta);
  });
}

export const COLUMNAS = {
  full_name: "Usuario", job_title: "Cargo", role_code: "Rol", is_active: "Estado", last_login_at: "Último acceso",
} as const;
export type Columna = keyof typeof COLUMNAS;
export type Orden = { columna: Columna; asc: boolean };

/** Lo que no tiene dato va siempre al final. */
export function ordenar(usuarios: DashboardUser[], { columna, asc }: Orden): DashboardUser[] {
  return [...usuarios].sort((a, b) => {
    const x = a[columna], y = b[columna];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    const orden = String(x).localeCompare(String(y), "es-PE", { numeric: true, sensitivity: "base" });
    return asc ? orden : -orden;
  });
}

export type Sesion = { id?: number; role: string } | null;

/** Qué puede hacer quien mira con una cuenta. Son las mismas reglas que aplica el servidor. */
export function permisos(sesion: Sesion, u: DashboardUser) {
  const jefe = sesion?.role === "super_admin";
  const propia = sesion?.id === u.id;
  return {
    propia,
    editar: jefe || propia || !["super_admin", "admin"].includes(rolDe(u)),
    cambiarRol: jefe,
    desactivar: !propia,
    codigos: jefe && propia,
    enlace: jefe && u.is_active && rolDe(u) !== "super_admin" && Boolean(u.email),
    archivar: jefe && !propia,
    eliminar: jefe && !propia,
  };
}

export type FichaUsuario = { nombre: string; cargo: string; otroCargo: string; rol: string; activo: boolean };

export function fichaDe(u: DashboardUser): FichaUsuario {
  const cargo = u.job_title ?? "";
  const enLista = !cargo || (cargo !== "Otro" && JOB_TITLE_OPTIONS.includes(cargo));
  return {
    nombre: u.full_name,
    cargo: enLista ? cargo : "Otro",
    otroCargo: enLista ? "" : cargo,
    rol: ROLES_ASIGNABLES.some((r) => r.value === rolDe(u)) ? rolDe(u) : "",
    activo: u.is_active,
  };
}

const cargoDe = (f: FichaUsuario) => (f.cargo === "Otro" ? f.otroCargo : f.cargo).trim();

/** Solo lo que cambió: guardar no pisa lo que otra persona editó mientras tanto. */
export function cambios(antes: FichaUsuario, ahora: FichaUsuario): Parameters<typeof updateUser>[1] {
  return {
    ...(ahora.nombre.trim() !== antes.nombre.trim() ? { full_name: ahora.nombre.trim() } : {}),
    ...(cargoDe(ahora) !== cargoDe(antes) ? { job_title: cargoDe(ahora) || null } : {}),
    ...(ahora.activo !== antes.activo ? { is_active: ahora.activo } : {}),
    ...(ahora.rol && ahora.rol !== antes.rol ? { role_code: ahora.rol } : {}),
  };
}

export function errorDe(f: FichaUsuario): string {
  if (!f.nombre.trim()) return "Escribe el nombre completo.";
  if (f.cargo === "Otro" && !f.otroCargo.trim()) return "Especifica el cargo.";
  return "";
}

export function useRefrescarUsuarios() {
  const cache = useQueryClient();
  return () => Promise.all([
    cache.invalidateQueries({ queryKey: QK.users() }),
    cache.invalidateQueries({ queryKey: QK.collaborators() }),
  ]);
}
