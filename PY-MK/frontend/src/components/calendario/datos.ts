/*
 * D-42 · calendario de trabajo: lo pone todo en días de Lima.
 *
 * Los instantes llegan del servidor en UTC sin zona. Un trabajo que cruza medianoche en Lima
 * (de 22:00 a 02:00) aparece en los dos días. Las fechas sin hora (inicio y cierre de un
 * proyecto) se quedan en su día tal cual. Aquí no se consulta nada: solo se ordena lo que
 * cada pantalla ya recibió, con el alcance que el servidor ya le aplicó a esa persona.
 */

export type TipoEvento = "ventana" | "orden" | "revision" | "proyecto";

export type Evento = {
  key: string;
  tipo: TipoEvento;
  titulo: string;
  /** Instante UTC sin zona, o un día AAAA-MM-DD si no tiene hora. */
  inicio: string;
  fin?: string | null;
  href: string;
  personas: number[];
  lineId?: number | null;
};

const LIMA_MS = 5 * 3600_000;
const DIA_MS = 86_400_000;
const SOLO_DIA = /^\d{4}-\d{2}-\d{2}$/;

const ms = (instante: string) =>
  Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(instante) ? instante : `${instante.slice(0, 19)}Z`);

/** El día de Lima de un instante, o el propio día si no tiene hora. */
export function diaLima(valor: string): string {
  if (SOLO_DIA.test(valor)) return valor;
  return new Date(ms(valor) - LIMA_MS).toISOString().slice(0, 10);
}

/** La hora de Lima, «22:00». Null para un día sin hora. */
export function horaLima(valor: string): string | null {
  if (SOLO_DIA.test(valor)) return null;
  return new Date(ms(valor) - LIMA_MS).toISOString().slice(11, 16);
}

export function sumarDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
}

/** Todos los días de Lima que toca un evento. Un fin justo a las 00:00 no ocupa el día siguiente. */
export function diasDe(e: Pick<Evento, "inicio" | "fin">): string[] {
  const desde = diaLima(e.inicio);
  if (!e.fin) return [desde];
  const finMs = SOLO_DIA.test(e.fin) ? Date.parse(`${e.fin}T00:00:00Z`) + LIMA_MS : ms(e.fin);
  const ultimo = horaLima(e.fin) === "00:00" && finMs > ms(SOLO_DIA.test(e.inicio) ? `${e.inicio}T05:00:00` : e.inicio)
    ? sumarDias(diaLima(e.fin), -1) : diaLima(e.fin);
  const dias: string[] = [];
  for (let d = desde; d <= ultimo && dias.length < 62; d = sumarDias(d, 1)) dias.push(d);
  return dias.length ? dias : [desde];
}

/** Lunes de la semana de ese día. */
export function lunes(dia: string): string {
  const semana = new Date(`${dia}T00:00:00Z`).getUTCDay(); // 0 domingo
  return sumarDias(dia, -((semana + 6) % 7));
}

/** Las semanas (de lunes a domingo) que cubren el mes de ese día. */
export function semanasDelMes(dia: string): string[][] {
  const primero = `${dia.slice(0, 7)}-01`;
  const siguiente = sumarDias(`${dia.slice(0, 7)}-28`, 4).slice(0, 7);
  const semanas: string[][] = [];
  for (let l = lunes(primero); l.slice(0, 7) <= dia.slice(0, 7) && l < `${siguiente}-01`; l = sumarDias(l, 7)) {
    semanas.push(Array.from({ length: 7 }, (_, i) => sumarDias(l, i)));
  }
  return semanas;
}

export function semanaDe(dia: string): string[] {
  const l = lunes(dia);
  return Array.from({ length: 7 }, (_, i) => sumarDias(l, i));
}

export type Filtros = { persona: number | null; linea: number | null };

export function filtrar(eventos: Evento[], { persona, linea }: Filtros): Evento[] {
  return eventos.filter((e) => (persona == null || e.personas.includes(persona)) && (linea == null || e.lineId === linea));
}

/** Por día de Lima, cada día ordenado por hora (lo de todo el día primero). */
export function porDia(eventos: Evento[], dias: string[]): Map<string, Evento[]> {
  const mapa = new Map(dias.map((d) => [d, [] as Evento[]]));
  for (const e of eventos) for (const d of diasDe(e)) mapa.get(d)?.push(e);
  for (const lista of mapa.values()) {
    lista.sort((a, b) => (horaEnDia(a) ?? "").localeCompare(horaEnDia(b) ?? "") || a.titulo.localeCompare(b.titulo, "es"));
  }
  return mapa;
}

const horaEnDia = (e: Evento) => horaLima(e.inicio);

/** La lista: desde un día, los días que tienen algo, en orden. */
export function lista(eventos: Evento[], desde: string, dias = 31): { dia: string; eventos: Evento[] }[] {
  const rango = Array.from({ length: dias }, (_, i) => sumarDias(desde, i));
  return [...porDia(eventos, rango)].filter(([, l]) => l.length).map(([dia, l]) => ({ dia, eventos: l }));
}
