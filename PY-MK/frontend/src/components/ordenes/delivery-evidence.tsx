import { fechaHora } from "@/components/portal/etiquetas";
import type { Content, Delivery, Evidence, Profile, Proof, Requirement, Revision } from "@/lib/api/delivery";
import s from "./delivery.module.css";

export const names: Record<Profile, string> = {
  web: "Web simple", managed: "TI gestionado", cloud: "Cloud", ot: "TI y operación industrial",
};

export function requirements(data: Delivery, value: Content): Requirement[] {
  return [...data.profiles[value.profile], ...(value.support ? [data.sla] : [])];
}

export function selection(data: Delivery, value: Content) {
  const codes = new Set(requirements(data, value).map((item) => item.code));
  return value.evidence.filter((row) => codes.has(row.code) || row.code.startsWith("extra-"));
}

export function EvidenceList({ data, value, update }: {
  data: Delivery; value: Content; update: (rows: Evidence[]) => void;
}) {
  const fixed = requirements(data, value);
  const extras = value.evidence.filter((row) => row.code.startsWith("extra-"));
  const items = [...fixed, ...extras.map(({ code, label }) => ({
    code, label: label || "Requisito adicional", responsible: "Equipo", mandatory: false, guidance: "",
  }))];
  const remove = (code: string) => value.evidence.filter((row) => row.code !== code);
  const change = (row: Evidence) => update([...remove(row.code), row]);
  const count = items.filter((item) => value.evidence.some((row) => row.code === item.code &&
    (data.documents.some((doc) => doc.id === row.document_id && doc.version === row.version) ||
      (!item.mandatory && (row.exception?.trim().length ?? 0) >= 12)))).length;
  return (
    <section className={s.list}>
      <div className={s.bar}>
        <h4>Evidencias de entrega</h4>
        <span aria-live="polite">{count} de {items.length} con sustento</span>
      </div>
      <progress aria-label="Requisitos con sustento" max={items.length} value={count} />
      {items.map(({ code, label, responsible, mandatory, guidance }, index) => {
        const row = value.evidence.find((item) => item.code === code) ?? { code };
        const extra = code.startsWith("extra-");
        const key = row.document_id ? row.document_id + "/" + row.version : row.exception != null ? "exception" : "";
        const missing = row.document_id && !data.documents.some((d) => d.id === row.document_id && d.version === row.version);
        return (
          <div key={code} className={s.evidence}>
            <div>
              {extra ? <label>Requisito {index + 1}
                <input required minLength={3} maxLength={100} value={row.label ?? ""}
                  onChange={(e) => change({ ...row, label: e.target.value })} />
              </label> : <><strong>{index + 1}. {label}</strong><p>{responsible} · {guidance}</p></>}
            </div>
            <div className={s.choice}>
              <label>Documento para {label}
                <select value={key} onChange={(e) => {
                  const selected = e.target.value;
                  const doc = data.documents.find((d) => d.id + "/" + d.version === selected);
                  change({ code, label: row.label, document_id: doc?.id, version: doc?.version,
                    exception: selected === "exception" ? "" : null });
                }}>
                  <option value="">Pendiente</option>
                  {missing && <option value={key} disabled>Versión sin vigencia. Elige otra.</option>}
                  {data.documents.map((d) => (
                    <option key={d.id} value={d.id + "/" + d.version}>{d.title} · v{d.version}{d.client_approved_at ? " · Conformidad del cliente" : ""}</option>
                  ))}
                  {!mandatory && <option value="exception">Solicitar excepción</option>}
                </select>
              </label>
              {row.exception != null && <label>Motivo para exceptuar {label}
                <textarea required minLength={12} maxLength={500} rows={2} value={row.exception}
                  onChange={(e) => change({ ...row, exception: e.target.value })} />
              </label>}
              {extra && <button className="button button-ghost" type="button"
                onClick={() => update(remove(code))}>Quitar requisito {index + 1}</button>}
            </div>
          </div>
        );
      })}
      {items.length < 32 && <button type="button" className="button button-secondary"
        onClick={() => update([...value.evidence, { code: "extra-" + crypto.randomUUID().slice(0, 24), label: "" }])}>
        Agregar requisito
      </button>}
    </section>
  );
}

function ProofInfo({ doc, project }: { doc: Proof; project: number }) {
  return <span><a href={"/dashboard/projects/" + project + "?tab=docs#documento-" + doc.id}
    target="_blank" rel="noopener noreferrer">{doc.title}</a> · v{doc.version} · {doc.owner ? "Responsable #" + doc.owner : "Sin responsable"} ·
    Revisión #{doc.reviewer} del {fechaHora(doc.verified_at)}
    {doc.client_approved_at && " · Conformidad del cliente del " + fechaHora(doc.client_approved_at)}</span>;
}

export function RevisionDetail({ row, project }: { row: Revision; project: number }) {
  const { content } = row;
  return (
    <details className={s.record}>
      <summary>Versión {row.revision} · {content.artifact} · {row.approved_at ? "Aprobada en su momento" : "Borrador"} · {fechaHora(row.created_at)}</summary>
      <p>{names[content.profile]} · Preparó #{row.created_by}{row.plan_revision && " · Plan v" + row.plan_revision}</p>
      {row.approved_at && <p>Aprobó #{row.approved_by} el {fechaHora(row.approved_at)} (Lima)</p>}
      <p className={s.scope}>{content.scope}</p>
      {content.window_id && <p>Ventana #{content.window_id}</p>}
      {content.deployment_id && <p>Despliegue #{content.deployment_id}</p>}
      {content.evidence.map((e) => {
        const doc = row.documents.find((d) => d.id === e.document_id);
        return <p key={e.code}><strong>{e.label}</strong> · {doc ? <ProofInfo project={project} doc={doc} />
          : e.exception ? "Excepción solicitada. " + e.exception : "Pendiente"}</p>;
      })}
    </details>
  );
}
