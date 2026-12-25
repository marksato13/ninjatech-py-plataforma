import { useState } from "react";
import { BackupCodes } from "@/components/usuarios/backup-codes";
import { ChevronDown, KeyRound, LogOut, Settings, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { cerrarSesion } from "@/lib/api/auth-api";
import { formatDashboardRoleLabel } from "@/lib/role-utils";
import { Avatar } from "@/components/ui/avatar";
import { DropdownMenu } from "@/components/ui/dropdown-menu";

type UserMenuProps = {
  name: string;
  role: string;
  profile?: string;
  settings?: boolean;
  photo?: string | null;
};

export function UserMenu({ name, role, profile, settings, photo }: UserMenuProps) {
  const router = useRouter();
  const [showCodes, setShowCodes] = useState(false);
  function handleLogout() {
    cerrarSesion();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
    <DropdownMenu
      label={"Menú de " + name}
      trigger={
        <>
          <Avatar name={name} photo={photo} />
          <span className="user-label">
            <span title={name}>{name}</span>
            <small>{formatDashboardRoleLabel(role)}</small>
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </>
      }
    >
      <div className="dropdown-caption">
        <strong>{name}</strong>
        <span>{formatDashboardRoleLabel(role)}</span>
      </div>
      {profile && <Link href={profile}><User size={16} aria-hidden="true" />Mi perfil</Link>}
      <button type="button" onClick={() => setShowCodes(true)}><KeyRound size={16} aria-hidden="true" />Códigos de respaldo</button>
      {settings && <Link href="/dashboard/settings"><Settings size={16} aria-hidden="true" />Configuración</Link>}
      <button type="button" onClick={handleLogout}><LogOut size={16} aria-hidden="true" />Cerrar sesión</button>
    </DropdownMenu>
    {showCodes && <BackupCodes close={() => setShowCodes(false)} />}
    </>
  );
}
