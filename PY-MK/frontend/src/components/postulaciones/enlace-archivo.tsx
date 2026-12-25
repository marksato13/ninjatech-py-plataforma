import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { notifyError } from "@/lib/alerts";
import { downloadFile } from "@/lib/api/client";

const SUBIDO = /^\/api\/v1(\/job-applications\/\d+\/attachments\/\d+\/download)$/;

/** Lo subido a la plataforma exige sesión y un enlace normal no la lleva: se descarga con ella. */
export function EnlaceArchivo({ url, nombre, className, children }: {
  url: string; nombre?: string | null; className?: string; children: ReactNode;
}) {
  const ruta = SUBIDO.exec(url)?.[1];
  const descarga = useMutation({
    mutationFn: () => downloadFile(ruta!, nombre || "archivo"),
    onError: (error) => void notifyError("No se pudo descargar", error.message),
  });
  if (ruta) {
    return (
      <button className={className} type="button" disabled={descarga.isPending} onClick={() => descarga.mutate()}>
        {descarga.isPending ? "Descargando…" : children}
      </button>
    );
  }
  if (!/^https?:\/\//i.test(url)) return <span>Enlace no válido: {url}</span>;
  return <a className={className} href={url} target="_blank" rel="noreferrer">{children}</a>;
}
