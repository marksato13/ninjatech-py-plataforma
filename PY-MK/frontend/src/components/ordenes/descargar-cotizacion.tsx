"use client";

import { useState } from "react";
import { FileDown } from "lucide-react";

import { downloadQuotePdf } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { mensajeError } from "@/components/ninja-dev/etiquetas";

/** D-40 · descarga la cotización en PDF. Un borrador sale marcado como tal, y el botón lo dice. */
export function DescargarCotizacion({ q }: { q: { id: number; number: string; version: number; status: string } }) {
  const [descargando, setDescargando] = useState(false);
  async function descargar() {
    if (descargando) return;
    setDescargando(true);
    try {
      await downloadQuotePdf(q.id, `${q.number}-v${q.version}`);
    } catch (err) {
      notifyError("No se pudo descargar la cotización", mensajeError(err));
    } finally {
      setDescargando(false);
    }
  }
  return (
    <button className="button button-secondary button-sm" type="button" disabled={descargando} onClick={descargar}>
      <FileDown size={14} aria-hidden="true" />{" "}
      {descargando ? "Descargando…" : q.status === "draft" ? "Descargar PDF (borrador)" : "Descargar PDF"}
    </button>
  );
}
