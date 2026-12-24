"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { createUser, DashboardUser, getClients, getMe, grantClientAccess } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { JOB_TITLE_OPTIONS } from "@/lib/constants";
import { QK } from "@/lib/query-keys";
import { userFormSchema, type UserFormValues } from "@/lib/validation";

type UserFormProps = {
  onCreated: (user: DashboardUser) => void;
};

export function UserForm({ onCreated }: UserFormProps) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm<UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      fullName: "",
      email: "",
      password: "",
      role: "collaborator",
      jobTitle: "",
      customJobTitle: "",
      clientId: "",
    },
  });

  const [organizationId, setOrganizationId] = useState<number | null>(null);
  const esSuperAdmin = getStoredUser()?.role === "super_admin";
  const rol = useWatch({ control, name: "role" });
  const queryClient = useQueryClient();
  const empresas = useQuery({ queryKey: QK.clients(), queryFn: () => getClients(), enabled: rol === "client" });
  const jobTitleValue = useWatch({ control, name: "jobTitle" });
  const firstError = useMemo(() => Object.values(errors)[0]?.message, [errors]);

  useEffect(() => {
    getMe()
      .then((me) => setOrganizationId(me.organization_id ?? null))
      .catch(() => setOrganizationId(null));
  }, []);

  async function onSubmit(values: UserFormValues) {
    if (!organizationId) {
      notifyError("No se pudo identificar tu organización");
      return;
    }

    try {
      const resolvedJobTitle = values.jobTitle === "Otro" ? values.customJobTitle : values.jobTitle;
      const normalizedJobTitle = resolvedJobTitle?.trim() || undefined;
      const created = await createUser({
        organization_id: organizationId,
        full_name: values.fullName,
        email: values.email,
        password: values.password,
        role_code: values.role,
        job_title: normalizedJobTitle,
      });
      let vinculado = true;
      if (values.role === "client") {
        const clientId = Number(values.clientId);
        try {
          await grantClientAccess(clientId, { user_id: created.id, position_title: normalizedJobTitle });
          void queryClient.invalidateQueries({ queryKey: QK.clientAccess(clientId) });
        } catch (err) {
          // La cuenta ya existe: se dice qué falta en vez de anunciar un alta fallida.
          vinculado = false;
          notifyError("Usuario creado sin empresa",
            `${err instanceof Error ? err.message : "No se pudo vincular"}. Dale acceso desde la ficha del cliente.`);
        }
      }
      onCreated(created);
      reset();
      if (vinculado) notifySuccess("Usuario creado", "Ya puede iniciar sesión.");
    } catch (err) {
      notifyError("No se pudo crear el usuario", err instanceof Error ? err.message : undefined);
    }
  }

  return (
    <form className="entity-form" onSubmit={handleSubmit(onSubmit)}>
      <input placeholder="Nombre completo" {...register("fullName")} required />
      <input placeholder="Correo" type="email" {...register("email")} required />
      <input placeholder="Contraseña temporal" type="password" {...register("password")} required />
      <select aria-label="Cargo" {...register("jobTitle")}>
        <option value="">Selecciona un cargo</option>
        {JOB_TITLE_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {jobTitleValue === "Otro" ? <input placeholder="Especifica el cargo" {...register("customJobTitle")} /> : null}
      <select aria-label="Rol" {...register("role")}>
        {esSuperAdmin ? <option value="admin">Admin</option> : null}
        <option value="collaborator">Carnalito</option>
        <option value="client">Cliente</option>
        {esSuperAdmin ? <option value="partner">Aliado externo</option> : null}
      </select>
      {!esSuperAdmin && rol === "collaborator" ? <p className="muted-small">Quedará en tus líneas.</p> : null}
      {rol === "client" ? (
        <>
          <select aria-label="Empresa" {...register("clientId")} aria-invalid={!!errors.clientId}>
            <option value="">{empresas.isPending ? "Cargando empresas…" : "Empresa del cliente"}</option>
            {(empresas.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
          {empresas.isError ? <p className="form-error" role="alert">No se pudieron cargar las empresas.</p> : null}
          {empresas.data?.length === 0 ? <p className="muted-small">Registra primero la empresa en Clientes.</p> : null}
        </>
      ) : null}
      {firstError ? <p className="form-error">{firstError}</p> : null}
      <button className="button button-primary" type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Guardando..." : "Crear usuario"}
      </button>
    </form>
  );
}
