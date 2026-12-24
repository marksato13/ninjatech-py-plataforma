"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getUsers } from "@/lib/api";
import { type Audit, type AuditUpdate, updateAudit } from "@/lib/api/audits";
import { QK } from "@/lib/query-keys";
import { auditEditSchema, statuses } from "./model";

type FormValues = z.input<typeof auditEditSchema>;

/** El cliente, el marco y el tipo no cambian: el plan y el programa ya se apoyan en ellos. */
export function AuditEditDialog({ audit, onClose, onSaved }: { audit: Audit; onClose: () => void; onSaved: () => void }) {
  const users = useQuery({ queryKey: QK.users(), queryFn: getUsers });
  // El auditor actual se conserva aunque ya no esté activo: se puede editar lo demás.
  const auditors = (users.data ?? []).filter(user => user.id !== audit.lead_auditor_id && user.is_active &&
    ["admin", "super_admin", "collaborator"].includes(user.role_code));
  const { register, handleSubmit, formState: { errors } } = useForm<FormValues, unknown, AuditUpdate>({
    resolver: zodResolver(auditEditSchema),
    defaultValues: {
      title: audit.title, objective: audit.objective ?? "", scope: audit.scope ?? "", status: audit.status,
      lead_auditor_id: String(audit.lead_auditor_id),
      planned_start: audit.planned_start ?? "", planned_end: audit.planned_end ?? "",
    },
  });
  const save = useMutation({
    mutationFn: ({ lead_auditor_id, ...changes }: AuditUpdate) => updateAudit(audit.id,
      // El servidor revisa la independencia del auditor solo cuando cambia.
      lead_auditor_id === audit.lead_auditor_id ? changes : { ...changes, lead_auditor_id }),
    onSuccess: () => { onSaved(); void notifySuccess("Encargo actualizado", audit.code); },
    onError: (error) => void notifyError("No se pudo guardar el encargo", error.message),
  });

  function field(name: keyof FormValues) {
    return { ...register(name), className: "input", "aria-invalid": !!errors[name] };
  }
  function error(name: keyof FormValues) {
    return errors[name] && <span className="form-error" role="alert">{errors[name].message}</span>;
  }

  return (
    <Modal isOpen size="advanced" title={`Editar ${audit.code}`} onClose={() => { if (!save.isPending) onClose(); }}
      footer={<>
        <Button variant="ghost" disabled={save.isPending} onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="edit-audit" loading={save.isPending}>Guardar cambios</Button>
      </>}>
      <form id="edit-audit" className="form-grid" noValidate
        onSubmit={handleSubmit(data => { if (!save.isPending) save.mutate(data); })}>
        <label className="form-field">Título del encargo
          <input {...field("title")} required maxLength={200} />
          {error("title")}
        </label>
        <div className="form-grid form-grid--2 items-start">
          <label className="form-field">Estado
            <select {...field("status")}>
              {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="form-field">Auditor líder
            <select {...field("lead_auditor_id")}>
              <option value={audit.lead_auditor_id}>{audit.lead_auditor_name ?? `Usuario #${audit.lead_auditor_id}`}</option>
              {auditors.map(user => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </select>
            {users.isError && <span className="form-hint" role="alert">No se pudo cargar el equipo: solo puedes conservar al auditor actual.</span>}
          </label>
          <label className="form-field">Objetivo (opcional)
            <textarea {...field("objective")} rows={3} />
          </label>
          <label className="form-field">Alcance (opcional)
            <textarea {...field("scope")} rows={3} />
          </label>
          <label className="form-field">Inicio previsto (opcional)
            <input {...field("planned_start")} type="date" />
            {error("planned_start")}
          </label>
          <label className="form-field">Fin previsto (opcional)
            <input {...field("planned_end")} type="date" />
            {error("planned_end")}
          </label>
        </div>
      </form>
    </Modal>
  );
}
