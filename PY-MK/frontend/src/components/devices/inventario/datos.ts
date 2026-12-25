import { useQuery, useQueryClient } from "@tanstack/react-query";

import { getAllClientSites, getClients, getIntegrations, getUsers, type DashboardUser, type DeviceItem } from "@/lib/api";
import { capsulaActiva } from "@/lib/capsulas";
import { QK } from "@/lib/query-keys";

// Las consolas son de la cápsula de telemetría. Apagada, sus rutas no existen en el backend.
export const TELEMETRIA = capsulaActiva("telemetria");

/** Lo que se puede escribir de un equipo, como texto de formulario. */
export const FICHA_VACIA = {
  hostname: "", site_id: "", integration_id: "", device_type: "", vendor: "", model: "", ip_address: "",
  serial_number: "", asset_tag: "", device_owner: "", status: "active", criticality: "", data_classification: "",
  responsible_user_id: "", warranty_expires_at: "",
};
export type FichaEquipo = typeof FICHA_VACIA;
export type Campo = keyof FichaEquipo;

const CAMPOS = Object.keys(FICHA_VACIA) as Campo[];
const NUMERICOS: Campo[] = ["site_id", "integration_id", "responsible_user_id"];

export function fichaDe(equipo: DeviceItem): FichaEquipo {
  return Object.fromEntries(CAMPOS.map((c) => [c, String(equipo[c] ?? "")])) as FichaEquipo;
}

/** Solo lo que cambió: guardar no pisa lo que otra persona editó mientras tanto. */
export function cambios(antes: FichaEquipo, ahora: FichaEquipo): Partial<Omit<DeviceItem, "id">> {
  return Object.fromEntries(CAMPOS.filter((c) => ahora[c].trim() !== antes[c].trim()).map((c) => {
    const valor = ahora[c].trim();
    return [c, !valor ? null : NUMERICOS.includes(c) ? Number(valor) : valor];
  }));
}

/** Clientes, sedes, consolas y personas a las que apunta un equipo. */
export function useReferencias(esAdmin: boolean) {
  const clientes = useQuery({ queryKey: QK.clients(), queryFn: () => getClients() });
  const sedes = useQuery({ queryKey: QK.allClientSites(), queryFn: () => getAllClientSites() });
  const consolas = useQuery({ queryKey: QK.integrations(), queryFn: () => getIntegrations(), enabled: TELEMETRIA });
  const personas = useQuery({ queryKey: QK.users(), queryFn: () => getUsers(), enabled: esAdmin });

  const lista = { clientes: clientes.data ?? [], sedes: sedes.data ?? [], consolas: consolas.data ?? [], personas: personas.data ?? [] };
  return {
    ...lista,
    consultaClientes: clientes,
    fallo: [clientes, sedes, consolas, personas].filter((q) => q.isError),
    sedeDe: (e: DeviceItem) => lista.sedes.find((s) => s.id === e.site_id),
    consolaDe: (e: DeviceItem) => lista.consolas.find((c) => c.id === e.integration_id),
    clienteDe(e: DeviceItem) {
      const id = this.sedeDe(e)?.client_id ?? this.consolaDe(e)?.client_id;
      return lista.clientes.find((c) => c.id === id);
    },
  };
}
export type Referencias = ReturnType<typeof useReferencias>;

export const puedeResponder = (u: DashboardUser) => u.is_active && u.role_code !== "client";

export function useRefrescarEquipos() {
  const cache = useQueryClient();
  return () => Promise.all([
    cache.invalidateQueries({ queryKey: [QK.devices()[0]] }),
    cache.invalidateQueries({ queryKey: QK.allAlerts() }),
  ]);
}
