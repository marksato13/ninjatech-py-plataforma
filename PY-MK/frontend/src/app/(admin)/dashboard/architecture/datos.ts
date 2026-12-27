/** D-25: nombres, cuentas y posiciones del editor de arquitectura, sin pantalla. */
import type { ArchitectureElement, ArchitectureLayer, ArchitectureModel, ArchitectureRelationship } from "@/lib/api";

export const CAPAS = [
  ["motivation", "Motivación"], ["business", "Negocio"], ["application", "Aplicación"],
  ["technology", "Tecnología"], ["implementation", "Implementación"],
] as const satisfies readonly [ArchitectureLayer, string][];

export const ESTADOS = [["baseline", "Actual"], ["target", "Objetivo"], ["transition", "Transición"]] as const;
export const SITUACIONES = [["draft", "Borrador"], ["approved", "Aprobado"], ["superseded", "Reemplazado"]] as const;

/** Los siete tipos que acepta el servidor, dichos para leerse de origen a destino. */
export const RELACIONES = [
  ["serving", "Sirve a"], ["assignment", "Se asigna a"], ["realization", "Realiza"], ["composition", "Se compone de"],
  ["flow", "Fluye hacia"], ["triggering", "Desencadena"], ["association", "Se asocia con"],
] as const;

/** Tipos ArchiMate habituales por capa. Son sugerencias: el campo admite cualquier otro. */
export const TIPOS: Record<ArchitectureLayer, string[]> = {
  motivation: ["Objetivo", "Requisito", "Principio", "Restricción", "Interesado"],
  business: ["Actor de negocio", "Rol de negocio", "Proceso de negocio", "Servicio de negocio", "Objeto de negocio"],
  application: ["Componente de aplicación", "Servicio de aplicación", "Interfaz de aplicación", "Objeto de datos"],
  technology: ["Nodo", "Dispositivo", "Software de sistema", "Servicio tecnológico", "Red de comunicación"],
  implementation: ["Paquete de trabajo", "Entregable", "Meseta", "Brecha"],
};

export const nombreCapa = (capa: string) => CAPAS.find(([k]) => k === capa)?.[1] ?? capa;
export const nombreRelacion = (tipo: string) => RELACIONES.find(([k]) => k === tipo)?.[1] ?? tipo;
export const nombreEstado = (estado: string) => ESTADOS.find(([k]) => k === estado)?.[1] ?? estado;
export const nombreSituacion = (s: string) => SITUACIONES.find(([k]) => k === s)?.[1] ?? s;

/** Lo que vino del inventario se cambia allí, no aquí. */
export const esDeInventario = (e: ArchitectureElement) => e.properties_json?.inventory_sync === true;
export const relacionDeInventario = (r: ArchitectureRelationship) => r.source_connection_id != null;

export function relacionesDe(model: ArchitectureModel, elementId: number): ArchitectureRelationship[] {
  return (model.relationships ?? []).filter(r => r.source_element_id === elementId || r.target_element_id === elementId);
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Qué se pierde al borrar, dicho para la confirmación. */
export function perdidaDeModelo(model: ArchitectureModel): string {
  return `Se borran sus ${plural(model.elements.length, "elemento", "elementos")} y ${plural((model.relationships ?? []).length, "relación", "relaciones")}. No se puede deshacer.`;
}
export function perdidaDeElemento(model: ArchitectureModel, elementId: number): string {
  const n = relacionesDe(model, elementId).length;
  if (!n) return "No tiene relaciones con otros elementos. No se puede deshacer.";
  return n === 1 ? "También se borra la relación que lo une con otro elemento. No se puede deshacer."
    : `También se borran las ${n} relaciones que lo unen con otros elementos. No se puede deshacer.`;
}

export type Nodo = { id: number; nombre: string; capa: ArchitectureLayer; x: number; y: number };
export type Arista = { id: number; desde: Nodo; hasta: Nodo; tipo: string };

export const ANCHO_NODO = 150;
export const ALTO_NODO = 44;
const SEPARACION_X = 30;
const ALTO_FILA = 96;
const MARGEN = 24;
const ETIQUETA_FILA = 110;

/** Una fila por capa con elementos, en el orden de ArchiMate, y los elementos repartidos a lo ancho. */
export function disposicion(model: ArchitectureModel) {
  const filas = CAPAS.map(([capa]) => model.elements.filter(e => e.layer === capa)).filter(f => f.length);
  const columnas = Math.max(1, ...filas.map(f => f.length));
  const ancho = ETIQUETA_FILA + MARGEN * 2 + columnas * ANCHO_NODO + (columnas - 1) * SEPARACION_X;
  const nodos = new Map<number, Nodo>();
  filas.forEach((fila, i) => {
    const usado = fila.length * ANCHO_NODO + (fila.length - 1) * SEPARACION_X;
    const inicio = ETIQUETA_FILA + MARGEN + (ancho - ETIQUETA_FILA - MARGEN * 2 - usado) / 2;
    fila.forEach((e, j) => nodos.set(e.id, {
      id: e.id, nombre: e.name, capa: e.layer, x: inicio + j * (ANCHO_NODO + SEPARACION_X), y: MARGEN + i * ALTO_FILA,
    }));
  });
  const aristas: Arista[] = (model.relationships ?? []).flatMap(r => {
    const desde = nodos.get(r.source_element_id);
    const hasta = nodos.get(r.target_element_id);
    return desde && hasta ? [{ id: r.id, desde, hasta, tipo: r.relationship_type }] : [];
  });
  return {
    ancho, alto: MARGEN * 2 + Math.max(1, filas.length) * ALTO_FILA - (ALTO_FILA - ALTO_NODO),
    filas: filas.map((f, i) => ({ capa: f[0].layer, y: MARGEN + i * ALTO_FILA })), nodos: [...nodos.values()], aristas,
  };
}
