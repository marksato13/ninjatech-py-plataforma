"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";

import { estimateChange, type SupportTicketItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { horasValidas } from "./datos";
import s from "./cambio.module.css";

/** El equipo estima un cambio, o lo reestima tras un rechazo. */
export function FormEstimar({ ticket, onHecho }: { ticket: SupportTicketItem; onHecho: (t: SupportTicketItem) => void }) {
  const [horas, setHoras] = useState(ticket.estimate_hours != null ? String(ticket.estimate_hours) : "");
  const [nota, setNota] = useState(ticket.estimate_note ?? "");

  const estimar = useMutation({
    mutationFn: () => estimateChange(ticket.id, { hours: Number(horas), note: nota.trim() || null }),
    onSuccess: (t) => {
      notifySuccess(ticket.client_decision === "rejected" ? "Estimación nueva enviada al cliente" : "Estimación enviada al cliente");
      onHecho(t);
    },
    onError: (err) => notifyError("No se pudo estimar", err instanceof Error ? err.message : undefined),
  });

  const validas = horasValidas(horas);

  return (
    <form
      className="entity-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (validas) estimar.mutate();
      }}
    >
      <label className={s.etiquetaHoras}>
        {ticket.estimate_hours != null ? "Reestimar (horas)" : "Horas estimadas"}
        <input
          type="number"
          inputMode="decimal"
          min={0.5}
          max={9999}
          step={0.5}
          value={horas}
          onChange={(e) => setHoras(e.target.value)}
          placeholder="Por ejemplo: 12"
        />
      </label>
      <textarea
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        rows={3}
        maxLength={1000}
        placeholder="Qué incluye la estimación (opcional, lo ve el cliente)"
      />
      <div className="panel-actions">
        <button className="button button-primary" type="submit" disabled={!validas || estimar.isPending}>
          {estimar.isPending ? "Enviando…" : ticket.estimate_hours != null ? "Enviar nueva estimación" : "Enviar estimación"}
        </button>
      </div>
      {ticket.client_decision === "rejected" ? (
        <span className="muted-small">Al reestimar, el cliente vuelve a decidir.</span>
      ) : null}
    </form>
  );
}
