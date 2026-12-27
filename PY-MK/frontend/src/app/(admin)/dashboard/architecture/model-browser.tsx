import type { UseMutationResult } from "@tanstack/react-query";
import { Layers, RefreshCw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { confirmAction } from "@/lib/alerts";
import type { ArchitectureLayer, ArchitectureModel, DashboardClient, TechnologySyncResult } from "@/lib/api";
import { ApiError } from "@/lib/session-expired";
import styles from "./architecture.module.css";
import { CAPAS as layers, ESTADOS, SITUACIONES } from "./datos";
import { AccionesElemento, AccionesModelo, NuevoElemento, Relaciones } from "./editor";
import { MapaModelo } from "./mapa";

const states = new Map<string, string>(ESTADOS);
const statuses = new Map<string, string>(SITUACIONES);

type BrowserProps = {
  models: ArchitectureModel[];
  clients: Pick<DashboardClient, "id" | "company_name">[];
  sync?: UseMutationResult<TechnologySyncResult, Error, number>;
  /** D-25: admin con escritura en Arquitectura. Crea, edita y borra en los modelos no aprobados. */
  canWrite?: boolean;
  onCambio?: () => Promise<unknown>;
};

export function ModelBrowser({ models, clients, sync, canWrite = false, onCambio = async () => {} }: BrowserProps) {
  const [clientId, setClientId] = useState("");
  const [modelId, setModelId] = useState<number>();
  const names = new Map(clients.map(client => [client.id, client.company_name]));
  const clientName = (id: number) => names.get(id) || `Cliente #${id}`;
  const ids = [...new Set(models.map(model => model.client_id))];
  const visible = models.filter(model => !clientId || String(model.client_id) === clientId);
  // Nunca conservar un objeto del resultado anterior al actualizar o cambiar de cliente.
  const selected = visible.find(model => model.id === modelId) ?? visible[0];

  return (
    <div className={styles.browser}>
      <section className={`panel ${styles.index}`} aria-label="Modelos de arquitectura">
        <label className="form-field">
          <span className="form-label">Cliente</span>
          <select className="input" value={clientId} onChange={event => {
            setClientId(event.target.value);
            setModelId(undefined);
          }}>
            <option value="">Todos los clientes</option>
            {clientId && !visible.length && <option value={clientId}>Cliente sin modelos</option>}
            {ids.map(id => <option key={id} value={id}>{clientName(id)}</option>)}
          </select>
        </label>
        <h3 className={styles.heading}>Modelos ({visible.length})</h3>
        <div className={styles.models}>
          {visible.map(model => (
            <button key={model.id} type="button" aria-pressed={selected?.id === model.id}
              className={styles.model} onClick={() => setModelId(model.id)}>
              <strong>{model.name}</strong>
              {!clientId && <span>{clientName(model.client_id)}</span>}
              <span>Versión {model.version} · {states.get(model.state) ?? model.state}</span>
            </button>
          ))}
        </div>
      </section>
      {selected ? (
        <ModelLayers key={selected.id} model={selected} client={clientName(selected.client_id)}
          sync={selected.status === "draft" ? sync : undefined} onStart={() => setModelId(selected.id)}
          editable={canWrite && selected.status !== "approved"} aprobado={canWrite && selected.status === "approved"}
          onCambio={onCambio} />
      ) : (
        <EmptyState icon={Layers} title="Este cliente ya no tiene modelos disponibles"
          action={{ label: "Ver todos los clientes", onClick: () => setClientId("") }} />
      )}
    </div>
  );
}

function syncError(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "No tienes permiso para sincronizar este modelo con el inventario.";
    if (error.status === 404) return "Este modelo ya no está disponible. Actualiza la lista.";
    if (error.status === 409) return "El modelo cambió o ya no admite la sincronización. Actualiza la lista.";
  }
  return "No se pudo confirmar la sincronización. Actualiza el modelo antes de volver a intentarlo.";
}

type LayerProps = {
  model: ArchitectureModel;
  client: string;
  sync?: BrowserProps["sync"];
  onStart: () => void;
  editable: boolean;
  /** Con permiso de escritura, pero el modelo está aprobado: se explica por qué no hay botones. */
  aprobado: boolean;
  onCambio: () => Promise<unknown>;
};

function ModelLayers({ model, client, sync, onStart, editable, aprobado, onCambio }: LayerProps) {
  const elements = model.elements.filter(item => item.model_id === model.id);
  // El mapa, las relaciones y las confirmaciones trabajan solo con lo que es de este modelo.
  const propio: ArchitectureModel = { ...model, elements,
    relationships: (model.relationships ?? []).filter(r => r.model_id === model.id) };
  const [layer, setLayer] = useState<ArchitectureLayer>(() =>
    layers.find(([key]) => elements.some(item => item.layer === key))?.[0] ?? "motivation"
  );
  const rows = elements.filter(item => item.layer === layer);
  const label = layers.find(([key]) => key === layer)?.[1];
  const current = sync?.variables === model.id ? sync : undefined;
  const cambio = async (capa?: ArchitectureLayer) => {
    await onCambio();
    if (capa) setLayer(capa);
  };

  async function synchronize() {
    if (!sync || sync.isPending) return;
    const confirmed = await confirmAction({
      title: "¿Sincronizar la capa tecnológica?",
      text: `Se crearán o actualizarán elementos de «${model.name}» (versión ${model.version}) con el inventario de ${client}.`,
      confirmText: "Sincronizar",
    });
    if (!confirmed) return;
    // Fijar también el primer modelo, que se muestra sin selección explícita.
    onStart();
    sync.mutate(model.id, { onSuccess: () => setLayer("technology") });
  }

  return (
    <section className={`panel ${styles.detail}`} aria-label="Detalle del modelo">
      <div className="panel-head">
        <div>
          <h3>{model.name}</h3>
          <p>{client} · Versión {model.version}{model.adm_phase && ` · Fase ADM ${model.adm_phase}`}</p>
        </div>
        <span className={`badge ${model.status === "approved" ? "badge-approved" : "badge-draft"}`}>
          {statuses.get(model.status) ?? model.status}
        </span>
      </div>
      {editable && <AccionesModelo model={propio} onCambio={onCambio} />}
      {aprobado && <p className="muted-small">Un modelo aprobado ya no se cambia. Crea una versión nueva para modificarlo.</p>}

      <MapaModelo model={propio} />

      {sync && (
        <div className={styles.sync}>
          <Button variant="secondary" onClick={synchronize} disabled={sync.isPending} loading={current?.isPending}>
            <RefreshCw size={16} aria-hidden="true" />
            {current?.isPending ? "Sincronizando…" : "Sincronizar capa tecnológica"}
          </Button>
          {current?.isSuccess && (
            <div role="status">
              <dl aria-label="Resultado de la sincronización">
                <div><dt>Creados</dt><dd>{current.data.created}</dd></div>
                <div><dt>Actualizados</dt><dd>{current.data.updated}</dd></div>
                <div><dt>Sin cambios</dt><dd>{current.data.unchanged}</dd></div>
              </dl>
            </div>
          )}
          {current?.isError && <p role="alert">{syncError(current.error)}</p>}
        </div>
      )}

      <div role="group" aria-label="Capas del modelo" className={styles.layers}>
        {layers.map(([key, name]) => (
          <button key={key} type="button" aria-pressed={key === layer} onClick={() => setLayer(key)}>
            {name} <span>{elements.filter(item => item.layer === key).length}</span>
          </button>
        ))}
      </div>

      {editable && <div className={styles.acciones}><NuevoElemento model={propio} capa={layer} onCambio={cambio} /></div>}

      {!elements.length ? (
        <EmptyState icon={Layers} title="Este modelo aún no tiene elementos"
          description={current?.isSuccess ? "No se encontraron elementos para incorporar desde el inventario."
            : sync ? `Sincroniza el inventario para incorporar elementos a la capa tecnológica${editable ? ", o crea uno con «Nuevo elemento»" : ""}.`
            : editable ? "Crea el primer elemento con «Nuevo elemento»."
            : "Elige otro modelo para consultar sus capas."} />
      ) : !rows.length ? (
        <EmptyState icon={Layers} title={`La capa de ${label} no tiene elementos`}
          description="Selecciona una capa con elementos para ver el detalle." />
      ) : (
        <table className={styles.table}>
          <caption className="sr-only">{model.name}, capa de {label}</caption>
          <thead>
            <tr>
              <th scope="col">Elemento</th>
              <th scope="col">Tipo ArchiMate</th>
              <th scope="col">Origen</th>
              {editable && <th scope="col">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(item => (
              <tr key={item.id}>
                <td>
                  <strong>{item.name}</strong>
                  {item.description && <p>{item.description}</p>}
                </td>
                <td data-label="Tipo ArchiMate">{item.element_type}</td>
                <td data-label="Origen">
                  <div>
                    {item.source_module || "Sin referencia"}{item.source_id && ` #${item.source_id}`}
                    {layer === "technology" && item.properties_json?.inventory_sync === true && (
                      <p>Sincronizado. Los cambios se hacen en el módulo de origen.</p>
                    )}
                  </div>
                </td>
                {editable && <td data-label="Acciones"><AccionesElemento model={propio} elemento={item} onCambio={cambio} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Relaciones model={propio} editable={editable} onCambio={onCambio} />
    </section>
  );
}
