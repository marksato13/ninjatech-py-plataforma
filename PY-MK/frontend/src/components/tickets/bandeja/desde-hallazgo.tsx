import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createTicketFromFinding, getSecurityReview, getSecurityReviews, type SecurityReviewDetail, type SecurityReviewItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getSeverityLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { motivo, PRIORIDADES } from "./datos";

type Props = { abierto: boolean; onCerrar: () => void; onCreado: () => void; nombreCliente: (id: number) => string };

/** P-03: crear un ticket a partir de un hallazgo de una revisión de seguridad. */
export function TicketDesdeHallazgo({ abierto, onCerrar, onCreado, nombreCliente }: Props) {
  const [revisionId, setRevisionId] = useState<number | null>(null);
  const [hallazgoId, setHallazgoId] = useState<number | null>(null);
  const [prioridad, setPrioridad] = useState("medium");
  const [guardando, setGuardando] = useState(false);
  const { data: revisiones = [] } = useQuery<SecurityReviewItem[]>({
    queryKey: QK.reviews({}), queryFn: () => getSecurityReviews({}), enabled: abierto,
  });
  const { data: revision = null } = useQuery<SecurityReviewDetail | null>({
    queryKey: QK.reviewDetail(revisionId),
    queryFn: () => (revisionId ? getSecurityReview(revisionId) : Promise.resolve(null)),
    enabled: !!revisionId,
  });

  function cerrar() {
    if (guardando) return;
    onCerrar();
    setRevisionId(null);
    setHallazgoId(null);
  }

  async function crear() {
    if (!hallazgoId || guardando) return;
    setGuardando(true);
    try {
      await createTicketFromFinding(hallazgoId, { priority: prioridad });
      notifySuccess("Ticket creado desde hallazgo");
      onCreado();
      onCerrar();
      setRevisionId(null);
      setHallazgoId(null);
      setPrioridad("medium");
    } catch (err) {
      notifyError("No se pudo crear", motivo(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal isOpen={abierto} title="Crear ticket desde hallazgo" onClose={cerrar}>
      <div className="entity-form">
        <label>Revisión de seguridad
          <select value={revisionId ?? ""} onChange={(e) => { setRevisionId(e.target.value ? Number(e.target.value) : null); setHallazgoId(null); }}>
            <option value="">Elige una revisión</option>
            {revisiones.filter((r) => (r.findings_count ?? 0) > 0).map((r) => (
              <option key={r.id} value={r.id}>
                #{r.id} · {nombreCliente(r.client_id)} · {r.findings_count} hallazgo{(r.findings_count ?? 0) !== 1 ? "s" : ""}
              </option>
            ))}
          </select>
        </label>
        {revisionId && revision ? (
          <label>Hallazgo
            <select value={hallazgoId ?? ""} onChange={(e) => setHallazgoId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Elige un hallazgo</option>
              {(revision.findings || []).map((f) => <option key={f.id} value={f.id}>[{getSeverityLabel(f.severity)}] {f.title.slice(0, 70)}</option>)}
            </select>
          </label>
        ) : null}
        {hallazgoId ? (
          <label>Prioridad del ticket
            <select value={prioridad} onChange={(e) => setPrioridad(e.target.value)}>
              {PRIORIDADES.map((item) => <option key={item} value={item}>{getSeverityLabel(item)}</option>)}
            </select>
          </label>
        ) : null}
        <div className="panel-actions">
          <button className="button button-primary" type="button" disabled={!hallazgoId || guardando} onClick={crear}>
            {guardando ? "Creando…" : "Crear ticket"}
          </button>
          <button className="button button-ghost" type="button" disabled={guardando} onClick={cerrar}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}
