import { useMutation } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { confirmDeleteStrict, notifyError, notifySuccess } from "@/lib/alerts";
import { archiveUser, deleteUser, type DashboardUser } from "@/lib/api";

import { permisos, useRefrescarUsuarios, type Sesion } from "./datos";

export type Dialogo = "perfil" | "editar" | "enlace" | "codigos";

type Props = {
  usuario: DashboardUser;
  sesion: Sesion;
  compacto?: boolean;
  onAbrir: (dialogo: Dialogo) => void;
};

export function AccionesDeUsuario({ usuario, sesion, compacto = false, onAbrir }: Props) {
  const refrescar = useRefrescarUsuarios();
  const puede = permisos(sesion, usuario);

  const archivo = useMutation({
    mutationFn: () => archiveUser(usuario.id),
    onSuccess: async () => {
      await refrescar();
      notifySuccess("Cuenta archivada", usuario.full_name);
    },
    onError: (error) => void notifyError("No se pudo archivar la cuenta", error.message),
  });
  const borrado = useMutation({
    mutationFn: () => deleteUser(usuario.id),
    onSuccess: async () => {
      await refrescar();
      notifySuccess("Usuario eliminado", usuario.full_name);
    },
    onError: (error) => void notifyError("No se pudo eliminar el usuario", error.message),
  });
  const ocupado = archivo.isPending || borrado.isPending;

  async function archivar() {
    const seguro = await confirmDeleteStrict({
      title: "¿Archivar esta cuenta?",
      text: "Se perderá el acceso, se cerrarán sus sesiones y se liberará el correo. Se conservará el historial.",
      expected: usuario.email,
      inputLabel: "Escribe el correo de la cuenta para confirmar",
    });
    if (seguro) archivo.mutate();
  }

  async function eliminar() {
    const seguro = await confirmDeleteStrict({
      title: "¿Eliminar este usuario?",
      text: "La cuenta se eliminará de forma permanente y su correo quedará libre. Se conservarán los eventos de auditoría sin identificar a la persona. Si hay vínculos de negocio, el borrado se bloqueará.",
      expected: usuario.email,
      inputLabel: "Escribe el correo del usuario para confirmar:",
    });
    if (seguro) borrado.mutate();
  }

  return (
    <>
      <Button variant={compacto ? "link" : "primary"} aria-label={`Ver perfil de ${usuario.full_name}`} onClick={() => onAbrir("perfil")}>
        Ver perfil
      </Button>
      {puede.editar ? (
        <Button variant={compacto ? "link" : "secondary"} aria-label={`Editar ${usuario.full_name}`} onClick={() => onAbrir("editar")}>
          Editar
        </Button>
      ) : null}
      {puede.codigos || puede.enlace || puede.archivar || puede.eliminar ? (
        <DropdownMenu label={`Acciones de ${usuario.full_name}`}>
          {puede.codigos ? <button type="button" onClick={() => onAbrir("codigos")}>Mis códigos de respaldo</button> : null}
          {puede.enlace ? <button type="button" onClick={() => onAbrir("enlace")}>Restablecer contraseña</button> : null}
          {puede.archivar ? (
            <button type="button" disabled={ocupado} onClick={() => void archivar()}>Archivar cuenta</button>
          ) : null}
          {puede.eliminar ? (
            <button className="danger-action" type="button" disabled={ocupado} onClick={() => void eliminar()}>
              <Trash2 size={16} aria-hidden="true" />Eliminar
            </button>
          ) : null}
        </DropdownMenu>
      ) : null}
    </>
  );
}
