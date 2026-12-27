import { detectVendor, parseCiscoIOS, type ParseResult } from "@/lib/config-parser";

/**
 * Lectura de un archivo de configuración, en el navegador. El contenido es información
 * sensible del cliente: no se envía a ningún sitio, no se registra en la consola y solo
 * se guarda si la persona lo pide al final.
 */

/** Un running-config real pesa unos pocos KB; 1 MB deja margen sin colgar la pestaña. */
export const TAMANO_MAXIMO = 1024 * 1024;

export type Lectura =
  | { estado: "ok"; texto: string; resultado: ParseResult }
  | { estado: "rechazado"; motivo: string };

const NOMBRE_FABRICANTE = { mikrotik: "MikroTik", pfsense: "pfSense" } as const;

/** Lo que se puede saber del archivo sin abrirlo. `null` si se puede leer. */
export function motivoArchivo(archivo: { size: number }): string | null {
  if (archivo.size === 0) return "El archivo está vacío. Revisa que la exportación terminara bien.";
  if (archivo.size > TAMANO_MAXIMO) return "El archivo pesa más de 1 MB, demasiado para una configuración. Sube solo el running-config del equipo.";
  return null;
}

/** Interpreta el texto ya leído. No registra nada. */
export function analizarTexto(texto: string): Lectura {
  if (!texto.trim()) return { estado: "rechazado", motivo: "El archivo está vacío. Revisa que la exportación terminara bien." };
  // Un archivo binario o con otra codificación trae caracteres nulos o de sustitución.
  if (/\u0000|\uFFFD/.test(texto)) {
    return { estado: "rechazado", motivo: "No se pudo leer: no parece un archivo de texto. Exporta la configuración como texto plano." };
  }
  const fabricante = detectVendor(texto);
  if (fabricante !== "cisco_ios") {
    const cual = fabricante === "unsupported" ? "un formato no reconocido" : NOMBRE_FABRICANTE[fabricante];
    return { estado: "rechazado", motivo: `Este archivo parece ser de ${cual}. Por ahora solo se lee Cisco IOS: no se interpretó a medias.` };
  }
  return { estado: "ok", texto, resultado: parseCiscoIOS(texto) };
}

/** Comprueba, lee e interpreta un archivo elegido por la persona. */
export async function leerConfiguracion(archivo: Blob & { name: string }): Promise<Lectura> {
  const motivo = motivoArchivo(archivo);
  if (motivo) return { estado: "rechazado", motivo };
  try {
    return analizarTexto(await archivo.text());
  } catch {
    return { estado: "rechazado", motivo: "No se pudo leer el archivo. Vuelve a elegirlo; si sigue fallando, cópialo de nuevo desde el equipo." };
  }
}
