"use client";

import { useId, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { DISPONIBILIDADES, SENIORITIES } from "@/components/directorio/ficha";
import { CollaboratorProfile, createCollaborator } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { collaboratorFormSchema, type CollaboratorFormValues } from "@/lib/validation";

type CollaboratorFormProps = {
  candidates: { id: number; full_name: string; email: string }[];
  onCreated: (profile: CollaboratorProfile) => void;
};

export function CollaboratorForm({ candidates, onCreated }: CollaboratorFormProps) {
  const field = useId();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CollaboratorFormValues>({
    resolver: zodResolver(collaboratorFormSchema),
    defaultValues: {
      userId: "",
      positionTitle: "",
      seniority: "",
      availability: "",
    },
  });

  const firstError = useMemo(() => Object.values(errors)[0]?.message, [errors]);

  async function onSubmit(values: CollaboratorFormValues) {
    if (!candidates.some((account) => account.id === Number(values.userId))) {
      notifyError("Selecciona una cuenta de colaborador disponible");
      return;
    }
    try {
      const created = await createCollaborator({
        user_id: Number(values.userId),
        position_title: values.positionTitle?.trim() || undefined,
        seniority: values.seniority?.trim() || undefined,
        availability_status: values.availability?.trim() || undefined,
      });
      onCreated(created);
      reset();
      notifySuccess("Ficha creada", "La cuenta ya aparece en Carnalitos.");
    } catch (err) {
      notifyError("No se pudo crear el perfil", err instanceof Error ? err.message : undefined);
    }
  }

  return (
    <form className="entity-form" onSubmit={handleSubmit(onSubmit)}>
      <label htmlFor={field}>Cuenta de colaborador</label>
      <select
        id={field}
        {...register("userId")}
        required
        disabled={candidates.length === 0}
        aria-invalid={Boolean(errors.userId)}
        aria-describedby={firstError || candidates.length === 0 ? `${field}-help` : undefined}
      >
        <option value="">Selecciona una cuenta</option>
        {candidates.map((account) => (
          <option key={account.id} value={account.id}>{account.full_name} ({account.email})</option>
        ))}
      </select>
      {candidates.length === 0 ? (
        <p id={`${field}-help`} className="muted-small">No hay cuentas de colaborador sin ficha disponibles.</p>
      ) : null}
      <label htmlFor={`${field}-position`}>Cargo</label>
      <input id={`${field}-position`} maxLength={120} {...register("positionTitle")} />
      <label htmlFor={`${field}-seniority`}>Seniority</label>
      <select id={`${field}-seniority`} {...register("seniority")}>
        <option value="">Sin indicar</option>
        {SENIORITIES.map((nivel) => <option key={nivel} value={nivel}>{nivel}</option>)}
      </select>
      <label htmlFor={`${field}-availability`}>Disponibilidad</label>
      <select id={`${field}-availability`} {...register("availability")}>
        <option value="">Sin estado</option>
        {DISPONIBILIDADES.map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
      </select>
      {firstError && candidates.length > 0 ? (
        <p id={`${field}-help`} className="form-error" role="alert">Selecciona una cuenta de colaborador.</p>
      ) : null}
      <button className="button button-primary" type="submit" disabled={isSubmitting || candidates.length === 0}>
        {isSubmitting ? "Guardando…" : "Crear ficha"}
      </button>
    </form>
  );
}
