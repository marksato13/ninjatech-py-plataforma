"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus, Users } from "lucide-react";
import { useMemo, useState } from "react";

import { UserForm } from "@/components/forms/user-form";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { UserCard } from "@/components/ui/user-card";
import { ViewModeToggle } from "@/components/ui/view-mode-toggle";
import { BackupCodes } from "@/components/usuarios/backup-codes";
import { AccionesDeUsuario, type Dialogo } from "@/components/usuarios/directorio/acciones";
import { filtrar, gruposDe, SIN_FILTROS, useRefrescarUsuarios, type FiltrosUsuarios } from "@/components/usuarios/directorio/datos";
import { EditarUsuario } from "@/components/usuarios/directorio/editar";
import { FiltrosDeUsuarios } from "@/components/usuarios/directorio/filtros";
import { PerfilDeUsuario } from "@/components/usuarios/directorio/perfil";
import { TablaDeUsuarios } from "@/components/usuarios/directorio/tabla";
import { EnlaceClave } from "@/components/usuarios/enlace-clave";
import { getUsers, type DashboardUser } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

export default function UsersPage() {
  const sesion = useMemo(() => getStoredUser(), []);
  const refrescar = useRefrescarUsuarios();
  const [filtros, setFiltros] = useState<FiltrosUsuarios>(SIN_FILTROS);
  const [vista, setVista] = useState<"cards" | "table">("cards");
  const [pagina, setPagina] = useState(1);
  const [creando, setCreando] = useState(false);
  const [abierto, setAbierto] = useState<{ dialogo: Dialogo; id: number } | null>(null);
  const cerrar = () => setAbierto(null);

  const consulta = useQuery({ queryKey: QK.users(), queryFn: () => getUsers() });
  const sinAcceso = consulta.error instanceof ApiError && [401, 403, 404].includes(consulta.error.status);
  const usuarios = sinAcceso ? undefined : consulta.data;
  const visibles = filtrar(usuarios ?? [], filtros);
  // Por id y no por copia: el diálogo muestra siempre lo último que mandó el servidor.
  const elegido = (dialogo: Dialogo) => (abierto?.dialogo === dialogo ? usuarios?.find((u) => u.id === abierto.id) : undefined);
  const perfil = elegido("perfil"), enlace = elegido("enlace");

  function cambiar(cambio: Partial<FiltrosUsuarios>) {
    setPagina(1);
    setFiltros((f) => ({ ...f, ...cambio }));
  }
  const limpiar = () => cambiar(SIN_FILTROS);
  const acciones = (usuario: DashboardUser, compacto = false) => (
    <AccionesDeUsuario usuario={usuario} sesion={sesion} compacto={compacto} onAbrir={(dialogo) => setAbierto({ dialogo, id: usuario.id })} />
  );

  return (
    <section className="page-stack">
      <div className="section-heading">
        <h2>Gestión de usuarios</h2>
        <div className="panel-actions">
          <ViewModeToggle mode={vista} onChange={setVista} />
          <button className="button button-primary" type="button" aria-haspopup="dialog" onClick={() => setCreando(true)}>
            <Plus size={18} aria-hidden="true" />Nuevo usuario
          </button>
        </div>
      </div>

      {consulta.isLoading ? <LoadingState>Cargando usuarios…</LoadingState> : null}
      {consulta.isError ? (
        <ErrorState onRetry={() => void consulta.refetch()} retrying={consulta.isFetching}>
          {usuarios ? "No se pudo actualizar la lista. Ves los últimos datos recibidos." : consulta.error.message}
        </ErrorState>
      ) : null}

      {usuarios ? (
        <>
          <FiltrosDeUsuarios usuarios={usuarios} filtros={filtros} total={visibles.length} onCambio={cambiar} onLimpiar={limpiar} />
          {visibles.length === 0 ? (
            usuarios.length === 0
              ? <EmptyState icon={Users} title="Todavía no hay usuarios que puedas ver." />
              : <EmptyState icon={Users} title="Sin coincidencias" description="Prueba con otro nombre, correo o rol." action={{ label: "Quitar filtros", onClick: limpiar }} />
          ) : vista === "cards" ? (
            <div className="category-grid">
              {gruposDe(visibles).filter((g) => g.usuarios.length).map((grupo) => (
                <section key={grupo.value} className="category-block">
                  <div className="category-title">
                    <h3 className="m-0 text-base font-semibold">{grupo.group}</h3>
                    <span className="badge">{grupo.usuarios.length}</span>
                  </div>
                  <div className="card-grid">
                    {grupo.usuarios.map((usuario) => <UserCard user={usuario} key={usuario.id}>{acciones(usuario)}</UserCard>)}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <TablaDeUsuarios usuarios={visibles} sesion={sesion} pagina={pagina} onPagina={setPagina} acciones={(u) => acciones(u, true)} />
          )}
        </>
      ) : null}

      <Modal isOpen={creando} title="Nuevo usuario" onClose={() => setCreando(false)}>
        <UserForm onCreated={() => { setCreando(false); void refrescar(); }} />
      </Modal>
      <EditarUsuario usuario={elegido("editar")} sesion={sesion} onCerrar={cerrar} />
      {perfil ? <PerfilDeUsuario usuario={perfil} conEnlace={sesion?.role === "super_admin"} onCerrar={cerrar} /> : null}
      {enlace ? <EnlaceClave user={enlace} manual onClose={cerrar} /> : null}
      {elegido("codigos") ? <BackupCodes close={cerrar} /> : null}
    </section>
  );
}
