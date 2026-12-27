"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";

import { estimateChange, type SupportTicketItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { HORAS_MAX, horasValidas, NOTA_MAX } from "./datos";
import s from "./cambio.module.css";

/**
 * El equipo estima un cambio, o lo reestima tras un rechazo. La estimación es dinero:
 * si el envío falla, las horas y la nota se quedan como estaban, y no se envía dos veces.
 */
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
  const errorHoras = horas.trim() !== "" && !validas;
  const id = `estimacion-${ticket.id}`;

  return (
    <form
      className="entity-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (validas && !estimar.isPending) estimar.mutate();
      }}
    >
      <div>
        <label className="form-field">
          {ticket.estimate_hours != null ? "Reestimar (horas)" : "Horas estimadas"}
          <input
            type="number"
            inputMode="decimal"
            min={0.5}
            max={HORAS_MAX}
            step={0.5}
            value={horas}
            onChange={(e) => setHoras(e.target.value)}
            placeholder="Por ejemplo: 12"
            aria-invalid={errorHoras || undefined}
            aria-describedby={errorHoras ? `${id}-horas` : undefined}
          />
        </label>
        {errorHoras ? (
          <p className={`form-error ${s.aviso}`} id={`${id}-horas`}>Escribe un número de horas mayor que 0 y de hasta {HORAS_MAX}.</p>
        ) : null}
      </div>
      <div>
        <label className="form-field">
          Qué incluye la estimación
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={3}
            maxLength={NOTA_MAX}
            aria-describedby={`${id}-nota`}
          />
        </label>
        <p className="form-hint" id={`${id}-nota`}>Opcional. El cliente la verá junto a las horas.</p>
      </div>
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
