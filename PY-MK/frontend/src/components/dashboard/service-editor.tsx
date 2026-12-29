"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { OfferFields, offerFieldsValid } from "@/components/servicios/offer-fields";
import { Button } from "@/components/ui/button";
import { DateLabel } from "@/components/ui/date-label";
import { Modal } from "@/components/ui/modal";
import { ServiceCard } from "@/components/ui/service-card";
import { Skeleton } from "@/components/ui/skeleton";
import { askReason, confirmAction, confirmApprove, confirmDelete, notifySuccess } from "@/lib/alerts";
import {
  discardServiceDraft, getServiceRevisions, publishServiceDraft, restoreServiceRevision, returnServiceDraft,
  saveServiceDraft, submitServiceDraft, type OfferDetails, type ServiceContent, type ServiceItem, type ServiceRevisions,
} from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

type Form = { offer_details: OfferDetails; title: string; category: string; summary: string; description: string; price_label: string; is_public: boolean; active: boolean };

const toForm = (c: ServiceContent): Form => ({
  offer_details: {
    ...(c.offer_details ?? { kind: "service", components: [], valid_from: null, valid_until: null }),
    readiness: c.readiness ?? c.offer_details?.readiness,
    training_goal: c.training_goal ?? c.offer_details?.training_goal,
    tools: c.tools ?? c.offer_details?.tools,
  },
  title: c.title, category: c.category ?? "", summary: c.summary ?? "", description: c.description ?? "",
  price_label: c.price_label ?? "", is_public: c.is_public, active: c.active,
});
const same = (a: Form, b: Form) => (Object.keys(a) as (keyof Form)[]).every((key) =>
  key === "offer_details" ? JSON.stringify(a[key]) === JSON.stringify(b[key])
    : typeof a[key] === "string" ? String(a[key]).trim() === String(b[key]).trim() : a[key] === b[key]);

type Props = { service: ServiceItem; services: ServiceItem[]; canPublish: boolean; onClose: () => void };

export function ServiceEditor({ service, services, canPublish, onClose }: Props) {
  const [dirty, setDirty] = useState(false);
  // Solo se vuelve a pedir a mano: un refresco automático pisaría lo que se está escribiendo.
  const revisions = useQuery({
    queryKey: QK.serviceRevisions(service.id), queryFn: () => getServiceRevisions(service.id),
    gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const draft = revisions.data?.draft;

  async function close() {
    if (dirty && !await confirmAction({
      title: "¿Cerrar sin guardar?", text: "Se perderán los cambios que no guardaste en el borrador.",
      confirmText: "Cerrar sin guardar", cancelText: "Seguir editando",
    })) return;
    onClose();
  }

  return (
    <Modal isOpen size="advanced" title={`Editar ${service.title}`} onClose={() => void close()}>
      {revisions.isError ? (
        <div role="alert">No se pudo cargar el servicio. <Button variant="link" onClick={() => void revisions.refetch()}>Reintentar</Button></div>
      ) : !revisions.data ? <Skeleton label="Cargando versiones" /> : (
        <EditorForm key={draft ? `${draft.id}-${draft.edit_version}` : "live"} service={service} services={services} data={revisions.data}
          canPublish={canPublish} dirty={dirty} setDirty={setDirty} reload={() => void revisions.refetch()} />
      )}
    </Modal>
  );
}

type FormProps = {
  service: ServiceItem; services: ServiceItem[]; data: ServiceRevisions; canPublish: boolean;
  dirty: boolean; setDirty: (dirty: boolean) => void; reload: () => void;
};

function EditorForm({ service, services, data, canPublish, dirty, setDirty, reload }: FormProps) {
  const queryClient = useQueryClient();
  const draft = data.draft ?? null;
  const base = toForm(draft ?? data.live);
  const [form, setForm] = useState(base);
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState<{ message: string; stale: boolean } | null>(null);
  const version = draft?.edit_version ?? 0;
  const submitted = draft?.status === "submitted";
  const valid = form.title.trim().length >= 2 && offerFieldsValid(form.offer_details);
  const visible = form.active && form.is_public;
  const decision = visible ? "Publicar" : "Aprobar uso interno";
  const nothingNew = same(form, toForm(data.live));

  function change(patch: Partial<Form>) {
    const next = { ...form, ...patch };
    setForm(next);
    setDirty(!same(next, base));
  }

  async function run(name: string, action: () => Promise<ServiceRevisions>, message: string, published = false) {
    if (busy) return;
    setBusy(name);
    setFailure(null);
    try {
      const result = await action();
      setDirty(false);
      queryClient.setQueryData(QK.serviceRevisions(service.id), result);
      void queryClient.invalidateQueries({ queryKey: QK.openRevisions() });
      if (published) {
        for (const queryKey of [QK.services(), QK.highlights(), QK.managedHighlights()]) void queryClient.invalidateQueries({ queryKey });
      }
      notifySuccess(message);
    } catch (err) {
      const known = err instanceof ApiError && [403, 404, 409, 422].includes(err.status);
      setFailure({
        message: known ? err.message : "No se pudo guardar el cambio. Lo que escribiste sigue aquí; vuelve a intentarlo.",
        stale: err instanceof ApiError && err.status === 409,
      });
    } finally {
      setBusy("");
    }
  }

  const save = () => saveServiceDraft(service.id, version, form);

  // Si hay cambios sin guardar, se envía lo que se ve en pantalla y no el borrador anterior.
  const submit = () => run("submit", async () => {
    const saved = dirty || !draft ? (await save()).draft : draft;
    if (!saved) throw new Error("sin borrador");
    return submitServiceDraft(service.id, saved.edit_version);
  }, "Enviado a aprobar");

  async function publish() {
    if (await confirmApprove({
      title: `¿${decision} para "${form.title}"?`, confirmText: decision,
      text: visible ? "La ficha se mostrará a visitantes y clientes. La versión actual queda guardada."
        : "La ficha quedará solo en el catálogo interno. Si estaba publicada, se retirará de la web y del portal.",
    })) await run("publish", () => publishServiceDraft(service.id, version), visible ? "Servicio publicado" : "Ficha interna aprobada", true);
  }

  async function giveBack() {
    const note = await askReason({
      title: "¿Qué hay que corregir?", placeholder: "Falta el precio…", confirmText: "Devolver", minLength: 3, maxLength: 500,
    });
    if (note) await run("return", () => returnServiceDraft(service.id, version, note), "Borrador devuelto");
  }

  async function discard() {
    if (await confirmDelete({
      title: "¿Descartar el borrador?", text: "Lo publicado no cambia. El borrador no se puede recuperar.", confirmText: "Descartar",
    })) await run("discard", () => discardServiceDraft(service.id, version), "Borrador descartado");
  }

  const text = (key: "title" | "category" | "summary" | "price_label", label: string, max: number) => (
    <label className="form-field">{label}
      <input required={key === "title"} maxLength={max} value={form[key]} disabled={!!busy} onChange={(e) => change({ [key]: e.target.value })} />
    </label>
  );
  const readiness = form.offer_details.readiness ?? (form.active ? "available" : "paused");
  const toggle = (key: "is_public", on: string, off: string) => (
    <label className="toggle-switch">
      <input type="checkbox" checked={form[key]} disabled={!!busy || readiness !== "available"} onChange={(e) => change({ [key]: e.target.checked })} />
      <span className="toggle-track"><span className="toggle-thumb" /></span>
      <span>{form[key] ? on : off}</span>
    </label>
  );

  return (
    <div className="grid gap-6">
      <div role="status" className="grid gap-1">
        {!draft ? <p>Editas la versión vigente. Nada cambia en la web hasta que se apruebe.</p> : submitted ? (
          <p><span className="badge badge-pending">Por aprobar</span> {draft.edited_by_name ? `Preparado por ${draft.edited_by_name}. ` : ""}
            {canPublish ? "Revisa el alcance y la visibilidad antes de aprobar." : "Un superadministrador tiene que aprobarlo. Si lo cambias, vuelve a borrador."}</p>
        ) : <p><span className="badge badge-draft">Borrador</span> Todavía no se ve en la web.</p>}
        {draft?.review_note && <p><strong>Para corregir:</strong> {draft.review_note}</p>}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="entity-form">
          {text("title", "Nombre del servicio *", 120)}
          {text("category", "Categoría (opcional)", 80)}
          {text("summary", "Resumen (opcional)", 255)}
          <label className="form-field">Descripción (opcional)
            <textarea rows={4} maxLength={1000} value={form.description} disabled={!!busy} onChange={(e) => change({ description: e.target.value })} />
          </label>
          {text("price_label", "Precio referencial (opcional)", 80)}
          <div className="flex flex-wrap gap-4">
            <label className="form-field">Estado del servicio
              <select aria-label="Estado del servicio" disabled={!!busy} value={readiness} onChange={(e) => {
                const state = e.target.value as NonNullable<OfferDetails["readiness"]>;
                change({ active: state === "available", is_public: state === "available" && form.is_public,
                  offer_details: { ...form.offer_details, readiness: state } });
              }}>
                <option value="available">Disponible</option><option value="training">En formación</option>
                <option value="pilot">En piloto</option><option value="paused">En pausa</option>
              </select>
            </label>
            {toggle("is_public", "Público", "Solo interno")}
          </div>
        </div>
        <section aria-label="Vista previa" className="grid min-w-0 gap-3">
          <h4>Vista previa en el portal del cliente</h4>
          {form.active && form.is_public
            ? <ServiceCard service={{ ...service, ...form, title: form.title.trim() || "Sin nombre" }}>{null}</ServiceCard>
            : <p>No se mostrará en la web ni en el portal: {form.active ? "está marcado como solo interno" : "está inactivo"}.</p>}
          {visible && <p className="muted-small">En /servicios el visitante ve el nombre en la lista del formulario. Si está destacado, también el resumen.</p>}
        </section>
      </div>

      <label className="form-field">Meta de formación{readiness === "training" ? " *" : " (opcional)"}
        <textarea disabled={!!busy} maxLength={500} rows={2} value={form.offer_details.training_goal ?? ""}
          onChange={(e) => change({ offer_details: { ...form.offer_details, training_goal: e.target.value || null } })} />
        {readiness === "training" && !form.offer_details.training_goal?.trim() && <span role="alert">Indica qué debe demostrar el equipo antes de ofrecer el servicio.</span>}
      </label>
      <label className="form-field">Herramientas del equipo (una por línea)
        <textarea rows={3} disabled={!!busy} value={(form.offer_details.tools ?? []).join("\n")}
          onChange={(e) => change({ offer_details: { ...form.offer_details, tools: e.target.value ? e.target.value.split("\n") : [] } })} />
        <span className="muted-small">Máximo 20 herramientas de 80 caracteres, sin líneas vacías. Esta información es interna.</span>
      </label>
      <OfferFields title={form.title} value={form.offer_details} services={services} serviceId={service.id} disabled={!!busy}
        canManagePrivate={canPublish} onChange={(offer_details) => change({ offer_details })} />
      {failure && <div role="alert">
        <p>{failure.message}</p>
        {failure.stale && <Button variant="link" onClick={() => { setDirty(false); setFailure(null); setForm(base); reload(); }}>
          Descartar lo escrito y cargar la última versión
        </Button>}
      </div>}

      <div className="form-actions flex-wrap">
        {draft && <Button variant="ghost" disabled={!!busy} onClick={() => void discard()}>Descartar borrador</Button>}
        <Button variant="secondary" loading={busy === "save"} disabled={!!busy || !dirty || !valid}
          onClick={() => void run("save", save, "Borrador guardado")}>Guardar borrador</Button>
        {submitted && !dirty ? canPublish && <>
          <Button variant="secondary" disabled={!!busy} onClick={() => void giveBack()}>Devolver</Button>
          <Button loading={busy === "publish"} disabled={!!busy} onClick={() => void publish()}>{decision}</Button>
        </> : <Button loading={busy === "submit"} disabled={!!busy || !valid || nothingNew} onClick={() => void submit()}>Enviar a aprobar</Button>}
      </div>

      <section aria-label="Versiones" className="grid gap-3">
        <h4>Versiones</h4>
        {!data.history.length ? <p className="muted-small">La versión actual se guardará aquí cuando publiques un cambio.</p> : (
          <ul className="grid gap-3">
            {data.history.map((item) => (
              <li key={item.id} className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong>Versión {item.revision}</strong>
                  {item.status === "published" && <span className="badge badge-active">Publicada</span>}
                  {item.approved_at
                    ? <span className="muted-small"><DateLabel value={item.approved_at} />{item.approved_by_name && ` · Aprobó ${item.approved_by_name}`}</span>
                    : <span className="muted-small">Contenido anterior al historial</span>}
                  {item.status === "superseded" && <Button variant="link" disabled={!!busy || !!draft || dirty}
                    aria-label={`Recuperar la versión ${item.revision}`}
                    onClick={() => void run("restore", () => restoreServiceRevision(service.id, item.id), "Versión copiada a un borrador")}>Recuperar</Button>}
                </div>
                <details>
                  <summary className="cursor-pointer">{item.title}<span className="sr-only">, contenido de la versión {item.revision}</span></summary>
                  {item.category && <p>{item.category}</p>}
                  {item.summary && <p className="whitespace-pre-line">{item.summary}</p>}
                  {item.description && <p className="whitespace-pre-line">{item.description}</p>}
                  <p>{item.price_label || "Precio a consultar"} · {!item.active ? "Inactivo" : item.is_public ? "Público" : "Solo interno"}</p>
                </details>
              </li>
            ))}
          </ul>
        )}
        {draft && data.history.some((item) => item.status === "superseded") &&
          <p className="muted-small">Para recuperar otra versión, publica o descarta antes este borrador.</p>}
      </section>
    </div>
  );
}