import { useMutation } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";

import { fechaHora } from "@/components/portal/etiquetas";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { createJobApplicationAttachment, uploadJobApplicationAttachment } from "@/lib/api";

import { EnlaceArchivo } from "./enlace-archivo";
import type { PropsPieza } from "./ficha";
import { textoPersona } from "./textos";

export function Adjuntos({ ficha, refrescar }: PropsPieza) {
  const { attachments } = ficha;
  return (
    <>
      <SubirArchivo ficha={ficha} refrescar={refrescar} />
      <AgregarEnlace ficha={ficha} refrescar={refrescar} />

      <h3 className="panel-head-spaced">Adjuntos registrados</h3>
      {attachments.length === 0 ? (
        <div className="empty-state">No hay adjuntos registrados.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head table-row-wide"><span>Archivo</span><span>Tipo</span><span>Agregado por</span><span>Fecha</span></div>
          {attachments.map((a) => (
            <div className="table-row table-row-wide" key={a.id}>
              <span>
                <EnlaceArchivo className="link-inline cursor-pointer border-0 bg-transparent text-left" url={a.file_url} nombre={a.file_name}>{a.file_name || "Abrir enlace"}</EnlaceArchivo>
              </span>
              <span>{a.file_type || "Sin tipo"}</span>
              <span>{textoPersona(a.uploaded_by_name, a.uploaded_by_user_id)}</span>
              <span>{fechaHora(a.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function SubirArchivo({ ficha: { application }, refrescar }: PropsPieza) {
  const campo = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const subir = useMutation({
    mutationFn: (file: File) => uploadJobApplicationAttachment(application.id, file),
    onSuccess: async () => {
      setArchivo(null);
      if (campo.current) campo.current.value = "";
      await refrescar();
      notifySuccess("Archivo subido", "Quedó en el historial.");
    },
    onError: (error) => void notifyError("No se pudo subir", error.message),
  });

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (archivo && !subir.isPending) subir.mutate(archivo);
  }

  return (
    <>
      <h3>Subir un archivo</h3>
      <form className="entity-form" onSubmit={guardar}>
        <label className="form-field">
          Archivo (PDF, Word, Excel o texto)
          <input ref={campo} className="input" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.txt" disabled={subir.isPending}
            onChange={(event) => setArchivo(event.target.files?.[0] ?? null)} />
        </label>
        {archivo?.name.toLowerCase().endsWith(".pdf") ? (
          <p className="form-status">Este PDF pasará a ser el CV de la postulación.</p>
        ) : null}
        <button className="button button-primary" type="submit" disabled={!archivo || subir.isPending}>
          {subir.isPending ? "Subiendo…" : "Subir archivo"}
        </button>
      </form>
    </>
  );
}

function AgregarEnlace({ ficha: { application }, refrescar }: PropsPieza) {
  const [url, setUrl] = useState("");
  const [tipo, setTipo] = useState("");
  const agregar = useMutation({
    mutationFn: () => createJobApplicationAttachment(application.id, { file_url: url.trim(), file_type: tipo.trim() || null }),
    onSuccess: async () => {
      setUrl("");
      setTipo("");
      await refrescar();
      notifySuccess("Enlace agregado", "Quedó en el historial.");
    },
    onError: (error) => void notifyError("No se pudo agregar", error.message),
  });

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (url.trim() && !agregar.isPending) agregar.mutate();
  }

  return (
    <>
      <h3 className="panel-head-spaced">Agregar un enlace</h3>
      <form className="entity-form" onSubmit={guardar}>
        <label className="form-field">
          Enlace
          <input className="input" type="url" maxLength={255} placeholder="https://" readOnly={agregar.isPending} value={url}
            onChange={(event) => setUrl(event.target.value)} />
        </label>
        <label className="form-field">
          Tipo (opcional)
          <input className="input" maxLength={80} readOnly={agregar.isPending} value={tipo}
            onChange={(event) => setTipo(event.target.value)} />
        </label>
        <button className="button button-secondary" type="submit" disabled={!url.trim() || agregar.isPending}>
          {agregar.isPending ? "Guardando…" : "Agregar enlace"}
        </button>
      </form>
    </>
  );
}
