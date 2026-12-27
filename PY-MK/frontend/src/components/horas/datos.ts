/** D-43: cuentas del registro de horas, sin pantalla, para probarlas solas. */

export const MAX_MINUTOS_DIA = 1440;
export const MAX_NOTA = 500;

/**
 * «1,5», «1.5», «1:30» o «90m» a minutos. `null` si no es una cantidad válida
 * (vacía, cero, negativa o de más de 24 h).
 */
export function aMinutos(texto: string): number | null {
  const t = texto.trim().toLowerCase().replace(",", ".");
  let minutos: number;
  const hm = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  const m = /^(\d{1,4})\s*m(in)?$/.exec(t);
  if (hm) minutos = Number(hm[1]) * 60 + Number(hm[2]);
  else if (m) minutos = Number(m[1]);
  else if (/^\d+(\.\d+)?$/.test(t)) minutos = Math.round(Number(t) * 60);
  else return null;
  return minutos > 0 && minutos <= MAX_MINUTOS_DIA ? minutos : null;
}

/** 90 → «1 h 30 min»; 60 → «1 h»; 15 → «15 min». */
export function textoHoras(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** 90 → «1,5» para volver a poner en el campo al corregir. */
export const aCampo = (minutos: number) => String(Math.round((minutos / 60) * 100) / 100).replace(".", ",");

/** Primer día del mes de un día AAAA-MM-DD. */
export const inicioDeMes = (dia: string) => `${dia.slice(0, 8)}01`;
