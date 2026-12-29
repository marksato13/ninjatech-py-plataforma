import { request, downloadFile, buildQuery } from "./client";

export type DeviceCriticality = "low" | "medium" | "high" | "critical";
export type DeviceDataClassification = "public" | "internal" | "confidential" | "restricted";

export type DeviceItem = {
  id: number;
  integration_id?: number | null;
  hostname: string;
  vendor?: string | null;
  model?: string | null;
  ip_address?: string | null;
  device_type?: string | null;
  status: string;
  site_id?: number | null;
  asset_tag?: string | null;
  serial_number?: string | null;
  device_owner?: string | null;
  warranty_expires_at?: string | null;
  last_seen_at?: string | null;
  criticality?: DeviceCriticality | null;
  data_classification?: DeviceDataClassification | null;
  responsible_user_id?: number | null;
};

type DeviceFilters = { client_id?: number; integration_id?: number; site_id?: number; device_status?: string };
type ExportFilters = DeviceFilters & { device_type?: string; criticality?: string };

export async function getDevices(filters?: DeviceFilters): Promise<DeviceItem[]> {
  return request<DeviceItem[]>(`/devices/${buildQuery({ ...filters })}`);
}

export async function createDevice(payload: Omit<DeviceItem, "id">): Promise<DeviceItem> {
  return request<DeviceItem>("/devices/", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateDevice(deviceId: number, payload: Partial<Omit<DeviceItem, "id">>): Promise<DeviceItem> {
  return request<DeviceItem>(`/devices/${deviceId}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function retireDevice(deviceId: number): Promise<DeviceItem> {
  return request<DeviceItem>(`/devices/${deviceId}`, { method: "DELETE" });
}

export async function exportDevicesXlsx(filters?: ExportFilters): Promise<void> {
  return downloadFile(`/devices/export-xlsx${buildQuery({ ...filters })}`, "inventario.xlsx");
}

/**
 * D-30: el cliente descarga su propio inventario. No se manda el cliente: el servidor lo saca
 * de la sesión. `tipo` es el grupo que muestra el portal («Firewall», «Equipo de usuario»…).
 */
export async function exportMyDevicesXlsx(filters?: { site_id?: number; device_status?: string; tipo?: string }): Promise<void> {
  return downloadFile(`/devices/mine/export-xlsx${buildQuery({ ...filters })}`, "mi_inventario.xlsx");
}

export type DeviceConfigItem = {
  id: number;
  device_id: number;
  vendor_detected: string;
  parsed_json: string;
  parse_warnings?: string | null;
  uploaded_by: number;
  uploaded_at?: string | null;
  has_raw_config: boolean;
};

export async function getDeviceConfigs(deviceId: number): Promise<DeviceConfigItem[]> {
  return request<DeviceConfigItem[]>(`/device-configs/?device_id=${deviceId}`);
}

export async function saveDeviceConfig(payload: {
  device_id: number;
  vendor_detected: string;
  parsed_json: string;
  parse_warnings?: string | null;
  raw_config?: string | null;
}): Promise<DeviceConfigItem> {
  return request<DeviceConfigItem>("/device-configs/", { method: "POST", body: JSON.stringify(payload) });
}
