import { useMutation } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, Trash2 } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { Button } from "@/components/ui/button";
import { DateLabel } from "@/components/ui/date-label";
import { Pagination } from "@/components/ui/pagination";
import { UserStatus } from "@/components/ui/user-card";
import { confirmDeleteStrict, notifyError, notifySuccess } from "@/lib/alerts";
import { deleteUser, type DashboardUser } from "@/lib/api";
import { useBulkSelection } from "@/lib/hooks/use-bulk-selection";
import { formatDashboardRoleLabel } from "@/lib/role-utils";

import { COLUMNAS, ordenar, permisos, useRefrescarUsuarios, type Columna, type Orden, type Sesion } from "./datos";

const POR_PAGINA = 12;

type Props = {
  usuarios: DashboardUser[];
  sesion: Sesion;
  pagina: number;
  onPagina: (pagina: number) => void;
  acciones: (usuario: DashboardUser) => React.ReactNode;
};

export function TablaDeUsuarios({ usuarios, sesion, pagina, onPagina, acciones }: Props) {
  const refrescar = useRefrescarUsuarios();
  const [orden, setOrden] = useState<Orden>({ columna: "full_name", asc: true });
  // Al filtrar o borrar puede haber menos páginas que la elegida.
  const actual = Math.max(1, Math.min(pagina, Math.ceil(usuarios.length / POR_PAGINA)));
  const filas = ordenar(usuarios, orden).slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA);
  const seleccion = useBulkSelection(filas.filter((u) => permisos(sesion, u).eliminar).map((u) => u.id));
  const puedeEliminar = sesion?.role === "super_admin";

  const borrado = useMutation({
    mutationFn: (ids: number[]) => Promise.allSettled(ids.map((id) => deleteUser(id))),
    onSuccess: async (resultados) => {
      seleccion.clear();
      await refrescar();
      const fallidos = resultados.filter((r) => r.status === "rejected").length;
      if (fallidos) {
        notifyError("Algunos usuarios no se pudieron eliminar",
          `${fallidos} de ${resultados.length} siguen en la lista. Si tienen datos asociados, archívalos desde su menú.`);
      } else notifySuccess("Usuarios eliminados");
    },
  });

  async function eliminar() {
    if (borrado.isPending) return;
    const ids = [...seleccion.selected];
    const seguro = await confirmDeleteStrict({
      title: ids.length === 1 ? "¿Eliminar 1 usuario?" : `¿Eliminar ${ids.length} usuarios?`,
      text: "Las cuentas seleccionadas se eliminarán de forma permanente y no se puede deshacer.",
      expected: "ELIMINAR",
      inputLabel: "Escribe ELIMINAR para confirmar:",
    });
    if (seguro) borrado.mutate(ids);
  }

  function ordenarPor(columna: Columna) {
    onPagina(1);
    setOrden((o) => ({ columna, asc: o.columna !== columna || !o.asc }));
  }

  return (
    <div className="panel data-table">
      {puedeEliminar ? (
        <BulkActionBar count={seleccion.count} itemLabel="usuario" onClear={seleccion.clear}
          actions={[{ label: borrado.isPending ? "Eliminando…" : "Eliminar", variant: "danger", icon: <Trash2 size={14} aria-hidden="true" />, onClick: () => void eliminar() }]} />
      ) : null}
      <table aria-label="Usuarios registrados">
        <thead>
          <tr>
            {puedeEliminar ? (
              <th scope="col">
                <input type="checkbox" checked={seleccion.allSelected} onChange={seleccion.toggleAll} aria-label="Seleccionar a todos en esta página" />
              </th>
            ) : null}
            {(Object.keys(COLUMNAS) as Columna[]).map((columna) => {
              const activa = orden.columna === columna;
              const Icono = !activa ? ArrowUpDown : orden.asc ? ArrowUp : ArrowDown;
              return (
                <th key={columna} scope="col" aria-sort={!activa ? "none" : orden.asc ? "ascending" : "descending"}>
                  <Button variant="ghost" onClick={() => ordenarPor(columna)}>{COLUMNAS[columna]}<Icono size={16} aria-hidden="true" /></Button>
                </th>
              );
            })}
            <th scope="col">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((usuario) => (
            <tr key={usuario.id}>
              {puedeEliminar ? (
                <td>
                  {permisos(sesion, usuario).eliminar ? (
                    <input type="checkbox" checked={seleccion.isSelected(usuario.id)} onChange={() => seleccion.toggle(usuario.id)}
                      aria-label={`Seleccionar a ${usuario.full_name}`} />
                  ) : null}
                </td>
              ) : null}
              <td>
                <div className="card-header">
                  <Avatar name={usuario.full_name || usuario.email} size="sm" />
                  <div className="card-title">
                    <b>{usuario.full_name}</b>
                    <span className="muted-small">{usuario.email}</span>
                  </div>
                </div>
              </td>
              <td data-label="Cargo">{usuario.job_title || "Sin cargo"}</td>
              <td data-label="Rol">{formatDashboardRoleLabel(usuario.role_code)}</td>
              <td data-label="Estado"><UserStatus active={usuario.is_active} /></td>
              <td data-label="Último acceso"><DateLabel value={usuario.last_login_at} fallback="Sin accesos registrados" /></td>
              <td><div className="panel-actions">{acciones(usuario)}</div></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={actual} pageSize={POR_PAGINA} total={usuarios.length} onChange={onPagina} />
    </div>
  );
}
