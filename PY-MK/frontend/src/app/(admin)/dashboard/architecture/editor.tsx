import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import {
  createArchitectureElement, createArchitectureModel, createArchitectureRelationship, deleteArchitectureElement,
  deleteArchitectureModel, deleteArchitectureRelationship, updateArchitectureElement, updateArchitectureModel,
  updateArchitectureRelationship, type ArchitectureElement, type ArchitectureLayer, type ArchitectureModel,
  type ArchitectureRelationship, type DashboardClient,
} from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";

import {
  CAPAS, ESTADOS, RELACIONES, SITUACIONES, TIPOS, esDeInventario, nombreRelacion, perdidaDeElemento, perdidaDeModelo,
  relacionDeInventario,
} from "./datos";
import { FormularioDialogo, type Campo, type Valores } from "./formulario";
import styles from "./architecture.module.css";

/** Tras cualquier cambio se vuelve a leer la lista de modelos: trae elementos y relaciones juntos. */
type Cambio = () => Promise<unknown>;

// Límites de las columnas del servidor.
const CAMPOS_MODELO: Campo[] = [
  { name: "name", label: "Nombre", required: true, maxLength: 160 },
  { name: "version", label: "Versión", required: true, maxLength: 40 },
  { name: "state", label: "Estado", type: "select", required: true, options: ESTADOS },
  { name: "adm_phase", label: "Fase ADM", maxLength: 20 },
];

const camposElemento = (capa: ArchitectureLayer): Campo[] => [
  { name: "layer", label: "Capa", type: "select", required: true, options: CAPAS },
  { name: "element_type", label: "Tipo ArchiMate", required: true, maxLength: 80, suggestions: TIPOS[capa] },
  { name: "name", label: "Nombre", required: true, maxLength: 160 },
  { name: "description", label: "Descripción", type: "textarea", maxLength: 2000 },
];

async function borrar(titulo: string, texto: string, accion: () => Promise<unknown>, exito: string, onCambio: Cambio) {
  if (!await confirmDelete({ title: titulo, text: texto, confirmText: "Borrar" })) return;
  try {
    await accion();
    notifySuccess(exito);
  } catch (err) {
    notifyError("No se pudo borrar", err instanceof Error ? err.message : undefined);
  } finally {
    await onCambio();
  }
}

/** Alta de un modelo para un cliente. */
export function NuevoModelo({ clients, onCambio }: { clients: Pick<DashboardClient, "id" | "company_name">[]; onCambio: Cambio }) {
  const [abierto, setAbierto] = useState(false);
  const opciones = clients.map(c => [String(c.id), c.company_name] as const);
  return (
    <>
      <button className="button button-primary" type="button" disabled={!clients.length} onClick={() => setAbierto(true)}
        title={clients.length ? undefined : "No hay clientes que puedas elegir"}>
        <Plus size={16} aria-hidden="true" /> Nuevo modelo
      </button>
      {abierto && (
        <FormularioDialogo titulo="Nuevo modelo de arquitectura" confirmar="Crear modelo" onCerrar={() => setAbierto(false)}
          campos={[{ name: "client_id", label: "Cliente", type: "select", required: true, options: opciones }, ...CAMPOS_MODELO]}
          iniciales={{ client_id: opciones[0]?.[0] ?? "", name: "", version: "1.0", state: "baseline", adm_phase: "" }}
          guardar={async v => {
            await createArchitectureModel({ client_id: Number(v.client_id), name: v.name, version: v.version, state: v.state,
              ...(v.adm_phase ? { adm_phase: v.adm_phase } : {}) } as Parameters<typeof createArchitectureModel>[0]);
            notifySuccess("Modelo creado");
            await onCambio();
          }} />
      )}
    </>
  );
}

/** Editar los datos del modelo o borrarlo entero. */
export function AccionesModelo({ model, onCambio }: { model: ArchitectureModel; onCambio: Cambio }) {
  const [editando, setEditando] = useState(false);
  return (
    <div className={styles.acciones}>
      <button className="button button-secondary button-sm" type="button" onClick={() => setEditando(true)}>
        <Pencil size={14} aria-hidden="true" /> Editar modelo
      </button>
      <button className="button button-ghost button-sm" type="button"
        onClick={() => void borrar(`¿Borrar el modelo «${model.name}»?`, perdidaDeModelo(model),
          () => deleteArchitectureModel(model.id), "Modelo borrado", onCambio)}>
        <Trash2 size={14} aria-hidden="true" /> Borrar modelo
      </button>
      {editando && (
        <FormularioDialogo titulo={`Editar ${model.name}`} confirmar="Guardar cambios" onCerrar={() => setEditando(false)}
          campos={[...CAMPOS_MODELO, { name: "status", label: "Situación", type: "select", required: true, options: SITUACIONES }]}
          iniciales={{ name: model.name, version: model.version, state: model.state, adm_phase: model.adm_phase ?? "", status: model.status }}
          guardar={async v => {
            await updateArchitectureModel(model.id, { ...v, adm_phase: v.adm_phase || null });
            notifySuccess("Modelo actualizado");
            await onCambio();
          }} />
      )}
    </div>
  );
}

/** Alta de un elemento en la capa que se está viendo. */
export function NuevoElemento({ model, capa, onCambio }: { model: ArchitectureModel; capa: ArchitectureLayer; onCambio: (c?: ArchitectureLayer) => Promise<unknown> }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button className="button button-secondary button-sm" type="button" onClick={() => setAbierto(true)}>
        <Plus size={14} aria-hidden="true" /> Nuevo elemento
      </button>
      {abierto && (
        <FormularioDialogo titulo="Nuevo elemento" confirmar="Crear elemento" onCerrar={() => setAbierto(false)}
          campos={camposElemento(capa)} iniciales={{ layer: capa, element_type: TIPOS[capa][0], name: "", description: "" }}
          guardar={async v => {
            await createArchitectureElement(model.id, { layer: v.layer as ArchitectureLayer, element_type: v.element_type,
              name: v.name, description: v.description || null });
            notifySuccess("Elemento creado");
            await onCambio(v.layer as ArchitectureLayer);
          }} />
      )}
    </>
  );
}

/** Editar o borrar un elemento. Lo que vino del inventario se cambia allí. */
export function AccionesElemento({ model, elemento, onCambio }: { model: ArchitectureModel; elemento: ArchitectureElement; onCambio: (c?: ArchitectureLayer) => Promise<unknown> }) {
  const [editando, setEditando] = useState(false);
  if (esDeInventario(elemento)) return <span className="muted-small">Del inventario</span>;
  return (
    <div className={styles.acciones}>
      <button className="button button-ghost button-sm" type="button" aria-label={`Editar ${elemento.name}`} onClick={() => setEditando(true)}>
        Editar
      </button>
      <button className="button button-ghost button-sm" type="button" aria-label={`Borrar ${elemento.name}`}
        onClick={() => void borrar(`¿Borrar «${elemento.name}»?`, perdidaDeElemento(model, elemento.id),
          () => deleteArchitectureElement(elemento.id), "Elemento borrado", () => onCambio())}>
        Borrar
      </button>
      {editando && (
        <FormularioDialogo titulo={`Editar ${elemento.name}`} confirmar="Guardar cambios" onCerrar={() => setEditando(false)}
          campos={camposElemento(elemento.layer)}
          iniciales={{ layer: elemento.layer, element_type: elemento.element_type, name: elemento.name, description: elemento.description ?? "" }}
          guardar={async v => {
            await updateArchitectureElement(elemento.id, { layer: v.layer as ArchitectureLayer, element_type: v.element_type,
              name: v.name, description: v.description || null });
            notifySuccess("Elemento actualizado");
            await onCambio(v.layer as ArchitectureLayer);
          }} />
      )}
    </div>
  );
}

const nombreDe = (model: ArchitectureModel, id: number) => model.elements.find(e => e.id === id)?.name ?? `Elemento #${id}`;

/** Lista de relaciones: es la vista equivalente al mapa y la que se edita. */
export function Relaciones({ model, editable, onCambio }: { model: ArchitectureModel; editable: boolean; onCambio: Cambio }) {
  const [dialogo, setDialogo] = useState<"nueva" | ArchitectureRelationship | null>(null);
  const opciones = model.elements.map(e => [String(e.id), e.name] as const);
  const nueva = dialogo === "nueva";
  const editada = dialogo && dialogo !== "nueva" ? dialogo : null;

  async function guardar(v: Valores) {
    if (editada) {
      await updateArchitectureRelationship(editada.id, { relationship_type: v.relationship_type, label: v.label || null });
      notifySuccess("Relación actualizada");
    } else {
      if (v.source_element_id === v.target_element_id) throw new Error("Elige dos elementos distintos.");
      await createArchitectureRelationship(model.id, { source_element_id: Number(v.source_element_id),
        target_element_id: Number(v.target_element_id), relationship_type: v.relationship_type, label: v.label || null });
      notifySuccess("Relación creada");
    }
    await onCambio();
  }

  return (
    <section aria-labelledby={`relaciones-${model.id}`} className={styles.relaciones}>
      <div className="panel-head">
        <h4 id={`relaciones-${model.id}`}>Relaciones ({(model.relationships ?? []).length})</h4>
        {editable && (
          <button className="button button-secondary button-sm" type="button" disabled={model.elements.length < 2}
            onClick={() => setDialogo("nueva")}>
            <Plus size={14} aria-hidden="true" /> Nueva relación
          </button>
        )}
      </div>
      {!(model.relationships ?? []).length ? (
        <p className="muted-small">{model.elements.length < 2 ? "Crea al menos dos elementos para relacionarlos." : "Todavía no hay relaciones."}</p>
      ) : (
        <table className={styles.table}>
          <caption className="sr-only">Relaciones de {model.name}</caption>
          <thead><tr><th scope="col">Origen</th><th scope="col">Relación</th><th scope="col">Destino</th>{editable && <th scope="col">Acciones</th>}</tr></thead>
          <tbody>
            {(model.relationships ?? []).map(r => {
              const texto = `${nombreDe(model, r.source_element_id)} ${nombreRelacion(r.relationship_type).toLowerCase()} ${nombreDe(model, r.target_element_id)}`;
              return (
                <tr key={r.id}>
                  <td>{nombreDe(model, r.source_element_id)}</td>
                  <td data-label="Relación">{nombreRelacion(r.relationship_type)}{r.label && <p>{r.label}</p>}</td>
                  <td data-label="Destino">{nombreDe(model, r.target_element_id)}</td>
                  {editable && (
                    <td data-label="Acciones">
                      {relacionDeInventario(r) ? <span className="muted-small">Del inventario</span> : (
                        <div className={styles.acciones}>
                          <button className="button button-ghost button-sm" type="button" aria-label={`Editar relación: ${texto}`}
                            onClick={() => setDialogo(r)}>Editar</button>
                          <button className="button button-ghost button-sm" type="button" aria-label={`Borrar relación: ${texto}`}
                            onClick={() => void borrar("¿Borrar esta relación?", `${texto}. Los dos elementos se conservan.`,
                              () => deleteArchitectureRelationship(r.id), "Relación borrada", onCambio)}>Borrar</button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {dialogo && (
        <FormularioDialogo titulo={nueva ? "Nueva relación" : "Editar relación"} confirmar={nueva ? "Crear relación" : "Guardar cambios"}
          onCerrar={() => setDialogo(null)} guardar={guardar}
          campos={[
            ...(nueva ? [
              { name: "source_element_id", label: "Origen", type: "select", required: true, options: opciones },
            ] as Campo[] : []),
            { name: "relationship_type", label: "Relación", type: "select", required: true, options: RELACIONES },
            ...(nueva ? [
              { name: "target_element_id", label: "Destino", type: "select", required: true, options: opciones },
            ] as Campo[] : []),
            { name: "label", label: "Etiqueta", maxLength: 160 },
          ]}
          iniciales={editada
            ? { relationship_type: editada.relationship_type, label: editada.label ?? "" }
            : { source_element_id: opciones[0]?.[0] ?? "", target_element_id: opciones[1]?.[0] ?? "", relationship_type: "serving", label: "" }} />
      )}
    </section>
  );
}
