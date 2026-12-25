import { EnlaceClave } from "@/components/usuarios/enlace-clave";
import { Avatar } from "@/components/ui/avatar";
import { DateLabel } from "@/components/ui/date-label";
import { Modal } from "@/components/ui/modal";
import type { DashboardUser } from "@/lib/api";
import { formatDashboardRoleLabel, getAccessLabel } from "@/lib/role-utils";

export function PerfilDeUsuario({ usuario, conEnlace, onCerrar }: { usuario: DashboardUser; conEnlace: boolean; onCerrar: () => void }) {
  const datos: [string, React.ReactNode][] = [
    ["Nombre", usuario.full_name],
    ["Correo", usuario.email],
    ["Rol", formatDashboardRoleLabel(usuario.role_code)],
    ["Acceso", getAccessLabel(usuario.role_code)],
    ["Cargo", usuario.job_title || "Sin cargo"],
    ["Estado", usuario.is_active ? "Activo" : "Inactivo"],
    ["Último acceso", <DateLabel key="acceso" value={usuario.last_login_at} fallback="Sin accesos registrados" />],
    ["Creado", <DateLabel key="creado" value={usuario.created_at} fallback="Sin fecha" />],
    ["Actualizado", <DateLabel key="actualizado" value={usuario.updated_at} fallback="Sin fecha" />],
  ];
  return (
    <Modal isOpen title="Detalle de usuario" onClose={onCerrar}>
      <div className="card-meta">
        <div className="col-span-full card-header">
          <Avatar name={usuario.full_name || usuario.email} size="xl" />
          <EnlaceClave user={usuario} manual={conEnlace} />
        </div>
        {datos.map(([nombre, valor]) => (
          <div key={nombre}><span className="card-label">{nombre}</span><span>{valor}</span></div>
        ))}
      </div>
    </Modal>
  );
}
