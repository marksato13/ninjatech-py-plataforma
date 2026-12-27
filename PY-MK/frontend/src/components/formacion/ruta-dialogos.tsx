"use client";

import type { FormEventHandler, ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { Modal } from "@/components/ui/modal";
import { notifySuccess } from "@/lib/alerts";
import {
  assignStudyPlan, requestStudyRepositoryAccess, resolveStudyRepositoryAccess, updateStudyModule, updateStudyPlan,
  type PlanAudience, type PlanDetalle, type RepositoryAccess, type RepositoryAccessDecision, type StudyModuleDetail,
} from "@/lib/api/study";
import { getUsers } from "@/lib/api/users";
import { QK } from "@/lib/query-keys";
import { isTechnologyLine, TECHNOLOGY_LINES } from "@/lib/tecnologias-info";
import { studyAssignmentSchema, studyModuleLinkSchema, studyPlanEditSchema, studyRepositoryAccessSchema } from "@/lib/validation";

import s from "./formacion.module.css";

export const AUDIENCE_LABELS: Record<PlanAudience, string> = {
  colaborador: "Carnalitos",
  cliente: "Clientes",
  ambos: "Ambos",
};

function useStudyAction<T>(action: (values: T) => Promise<unknown>, success: string, close: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: QK.studyAll() });
      close();
      notifySuccess(success);
    },
  });
}

type DialogFormProps = {
  title: string;
  close: () => void;
  submit: FormEventHandler<HTMLFormElement>;
  action: { isPending: boolean; error: Error | null };
  label: string;
  children: ReactNode;
  blocked?: boolean;
};

function DialogForm({ title, close, submit, action, label, children, blocked }: DialogFormProps) {
  const dismiss = () => { if (!action.isPending) close(); };
  return (
    <Modal isOpen focusTitle title={title} onClose={dismiss} backdropClassName={s.studyModal}>
      <form noValidate autoComplete="off" className={s.studyForm} onSubmit={submit} aria-busy={action.isPending}>
        <fieldset className={s.studyForm} disabled={action.isPending}>
          {children}
        </fieldset>
        <div aria-live="polite">
          {action.error ? <p className="form-error">{action.error.message}</p> : null}
        </div>
        <div className={s.formActions}>
          <button type="button" className="button button-secondary" onClick={dismiss} disabled={action.isPending}>
            Cancelar
          </button>
          <button type="submit" className="button button-primary" disabled={action.isPending || blocked}>
            {action.isPending ? "Guardando…" : label}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Field({ name, label, error, children }: { name: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className={s.studyField}>
      <label htmlFor={name}>{label}</label>
      {children}
      <div aria-live="polite">{error ? <p className="form-error" id={name + "-error"}>{error}</p> : null}</div>
    </div>
  );
}

function fieldProps(name: string, error?: string) {
  return { id: name, "aria-invalid": Boolean(error), "aria-describedby": error ? name + "-error" : undefined };
}

type PlanDialogProps = { plan: PlanDetalle; close: () => void };

export function EditPlanDialog({ plan, close }: PlanDialogProps) {
  const { register, handleSubmit, formState: { errors, dirtyFields } } = useForm<z.infer<typeof studyPlanEditSchema>>({
    resolver: zodResolver(studyPlanEditSchema),
    mode: "onBlur",
    defaultValues: {
      line: isTechnologyLine(plan.line) ? plan.line : "",
      provider: plan.provider ?? "fabricante",
      audience: plan.audience ?? "colaborador",
      repository_url: plan.repository_url ?? "",
    },
  });
  const action = useStudyAction((values: z.infer<typeof studyPlanEditSchema>) => updateStudyPlan(plan.id, {
    ...(dirtyFields.line ? { line: values.line || null } : {}),
    ...(dirtyFields.provider ? { provider: values.provider } : {}),
    ...(dirtyFields.audience ? { audience: values.audience } : {}),
    ...(dirtyFields.repository_url ? { repository_url: values.repository_url.trim() || null } : {}),
  }), "Ruta actualizada", close);

  return (
    <DialogForm title="Editar ruta" close={close} action={action} label="Guardar ruta"
      submit={handleSubmit((values) => { if (Object.keys(dirtyFields).length) action.mutate(values); else close(); })}>
      <Field name="line" label="Línea" error={errors.line?.message}>
        <select {...register("line")} {...fieldProps("line", errors.line?.message)}>
          <option value="">Sin línea</option>
          {Object.entries(TECHNOLOGY_LINES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Field>
      <Field name="provider" label="Proveedor" error={errors.provider?.message}>
        <select {...register("provider")} {...fieldProps("provider", errors.provider?.message)}>
          <option value="fabricante">Fabricante</option>
          <option value="ninjatech">NinjaTech</option>
        </select>
      </Field>
      <Field name="audience" label="Público" error={errors.audience?.message}>
        <select {...register("audience")} {...fieldProps("audience", errors.audience?.message)}>
          {Object.entries(AUDIENCE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Field>
      <Field name="repository_url" label="Enlace al repositorio (opcional)" error={errors.repository_url?.message}>
        <input type="url" spellCheck={false} {...register("repository_url")} {...fieldProps("repository_url", errors.repository_url?.message)} />
        {plan.repository_url ? <p className="muted-small">Para quitar el enlace, borra su contenido y guarda la ruta.</p> : null}
      </Field>
    </DialogForm>
  );
}

export function EditModuleLinkDialog({ module, close }: { module: StudyModuleDetail; close: () => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof studyModuleLinkSchema>>({
    resolver: zodResolver(studyModuleLinkSchema),
    mode: "onBlur",
    defaultValues: { resource_url: module.resource_url ?? "" },
  });
  const action = useStudyAction(
    (values: z.infer<typeof studyModuleLinkSchema>) => updateStudyModule(module.id, values.resource_url.trim() || null),
    "Material actualizado",
    close,
  );
  return (
    <DialogForm title="Editar enlace de material" close={close} action={action} label="Guardar enlace"
      submit={handleSubmit((values) => action.mutate(values))}>
      <p>{module.title}</p>
      <Field name="resource_url" label="Enlace de material (opcional)" error={errors.resource_url?.message}>
        <input type="url" spellCheck={false} {...register("resource_url")} {...fieldProps("resource_url", errors.resource_url?.message)} />
        {module.resource_url ? <p className="muted-small">Para quitar el enlace, borra su contenido y guarda.</p> : null}
      </Field>
    </DialogForm>
  );
}

export function AssignPlanDialog({ plan, close }: PlanDialogProps) {
  const users = useQuery({ queryKey: QK.users(), queryFn: getUsers });
  const people = users.data?.filter((person) => person.is_active) ?? [];
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof studyAssignmentSchema>>({
    resolver: zodResolver(studyAssignmentSchema),
    mode: "onBlur",
    defaultValues: { user_id: "", target_date: "", weekly_hours: "" },
  });
  const action = useStudyAction((values: z.infer<typeof studyAssignmentSchema>) => assignStudyPlan(plan.id, {
    user_id: Number(values.user_id),
    target_date: values.target_date || undefined,
    weekly_hours: values.weekly_hours ? Number(values.weekly_hours) : undefined,
  }), "Ruta asignada", close);
  const unavailable = users.isPending || users.isError || people.length === 0;
  return (
    <DialogForm title="Asignar ruta" close={close} action={action} label="Asignar" blocked={unavailable}
      submit={handleSubmit((values) => { if (!unavailable) action.mutate(values); })}>
      <p>{plan.name} · {AUDIENCE_LABELS[plan.audience ?? "colaborador"]}</p>
      {users.isPending ? <p role="status">Cargando personas…</p> : null}
      {users.isError ? (
        <div className={s.actions}>
          <p className="form-error" role="alert">No se pudieron cargar las personas.</p>
          <button type="button" className="button button-secondary" disabled={users.isFetching}
            onClick={() => void users.refetch()}>Reintentar</button>
        </div>
      ) : null}
      {users.isSuccess && !people.length ? <p role="status">No hay personas activas disponibles para asignar la ruta.</p> : null}
      <Field name="user_id" label="Persona" error={errors.user_id?.message}>
        <select {...register("user_id")} {...fieldProps("user_id", errors.user_id?.message)} disabled={unavailable} required>
          <option value="">Selecciona una persona</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>{person.full_name} ({person.email})</option>
          ))}
        </select>
      </Field>
      <Field name="target_date" label="Fecha objetivo (opcional)" error={errors.target_date?.message}>
        <input type="date" {...register("target_date")} {...fieldProps("target_date", errors.target_date?.message)} />
      </Field>
      <Field name="weekly_hours" label="Horas por semana (opcional)" error={errors.weekly_hours?.message}>
        <input type="number" min="1" max="80" step="1" {...register("weekly_hours")} {...fieldProps("weekly_hours", errors.weekly_hours?.message)} />
      </Field>
    </DialogForm>
  );
}

export function RepositoryRequestDialog({ plan, close }: PlanDialogProps) {
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof studyRepositoryAccessSchema>>({
    resolver: zodResolver(studyRepositoryAccessSchema),
    mode: "onBlur",
    defaultValues: { github_user: "", note: "" },
  });
  const action = useStudyAction((values: z.infer<typeof studyRepositoryAccessSchema>) => requestStudyRepositoryAccess(plan.id, {
    github_user: values.github_user.trim().replace(/^@/, ""),
    note: values.note.trim() || undefined,
  }), "Pedido de acceso enviado", close);
  return (
    <DialogForm title="Pedir acceso al repositorio" close={close} action={action} label="Enviar pedido"
      submit={handleSubmit((values) => action.mutate(values))}>
      <Field name="github_user" label="Usuario de GitHub" error={errors.github_user?.message}>
        <input spellCheck={false} autoCapitalize="none" maxLength={40} required {...register("github_user")}
          {...fieldProps("github_user", errors.github_user?.message)} />
      </Field>
      <Field name="note" label="Nota (opcional)" error={errors.note?.message}>
        <textarea rows={3} maxLength={300} {...register("note")} {...fieldProps("note", errors.note?.message)} />
      </Field>
    </DialogForm>
  );
}

export function ResolveRepositoryDialog({ request, status, close }: {
  request: RepositoryAccess;
  status: RepositoryAccessDecision;
  close: () => void;
}) {
  const grant = status === "concedido";
  const action = useStudyAction(() => resolveStudyRepositoryAccess(request.id, status), grant ? "Pedido concedido" : "Pedido rechazado", close);
  return (
    <DialogForm title={grant ? "Conceder acceso" : "Rechazar pedido"} close={close} action={action}
      label={grant ? "Confirmar acceso" : "Rechazar pedido"} submit={(event) => { event.preventDefault(); action.mutate(); }}>
      <p>{request.user_name} · {request.plan_name}</p>
      {grant ? (
        <p>Invita a <strong translate="no">@{request.github_user}</strong> en GitHub: la plataforma no lo hace sola.</p>
      ) : (
        <p>El pedido de <strong translate="no">@{request.github_user}</strong> quedará marcado como rechazado.</p>
      )}
    </DialogForm>
  );
}
