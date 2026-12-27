import Link from "next/link";

import s from "./personal.module.css";

/** Algo asignado a la persona, con su acceso directo. `dia` es un día de Lima (AAAA-MM-DD) o null. */
export type Asunto = {
  key: string;
  href: string;
  title: string;
  label: string;
  dia: string | null;
  /** Desempata dentro del mismo día: menor, antes. */
  prioridad: number;
  /** Dónde está el resto, si no cabe todo. */
  modulo: { href: string; nombre: string };
};

export type Grupo = "vencido" | "hoy" | "proximo" | "sin-fecha";

const GRUPOS: { id: Grupo; titulo: string }[] = [
  { id: "vencido", titulo: "Vencido" },
  { id: "hoy", titulo: "Para hoy" },
  { id: "proximo", titulo: "Próximo" },
  { id: "sin-fecha", titulo: "Sin fecha" },
];

/** Cuántos se muestran antes de enlazar al resto. Lo vencido y lo de hoy van primero. */
export const LIMITE = 8;

const LIMA_MS = 5 * 3600_000;

/** Un instante del servidor (UTC sin zona) al día de Lima en que cae. */
export function diaDeLimaDe(instante: string | null | undefined): string | null {
  if (!instante) return null;
  const ms = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(instante) ? instante : `${instante.slice(0, 19)}Z`);
  return Number.isNaN(ms) ? null : new Date(ms - LIMA_MS).toISOString().slice(0, 10);
}

export function grupoDe(dia: string | null, hoy: string): Grupo {
  if (!dia) return "sin-fecha";
  return dia < hoy ? "vencido" : dia === hoy ? "hoy" : "proximo";
}

const ORDEN: Record<Grupo, number> = { vencido: 0, hoy: 1, proximo: 2, "sin-fecha": 3 };

/** Lo vencido primero; dentro de cada grupo, por fecha y después por prioridad. */
export function ordenarMiDia(asuntos: Asunto[], hoy: string): (Asunto & { grupo: Grupo })[] {
  return asuntos
    .map((a) => ({ ...a, grupo: grupoDe(a.dia, hoy) }))
    .sort((a, b) => ORDEN[a.grupo] - ORDEN[b.grupo]
      || (a.dia ?? "").localeCompare(b.dia ?? "")
      || a.prioridad - b.prioridad
      || a.title.localeCompare(b.title, "es"));
}

/** Lo que cabe y, de lo que no, cuántos quedan en cada módulo. */
export function recortar<T extends Asunto>(ordenados: T[], limite = LIMITE) {
  const visibles = ordenados.slice(0, limite);
  const resto = new Map<string, { href: string; nombre: string; cantidad: number }>();
  for (const a of ordenados.slice(limite)) {
    const actual = resto.get(a.modulo.href) ?? { ...a.modulo, cantidad: 0 };
    actual.cantidad++;
    resto.set(a.modulo.href, actual);
  }
  return { visibles, resto: [...resto.values()] };
}

const fechaCorta = (dia: string) =>
  new Date(`${dia}T12:00:00Z`).toLocaleDateString("es-PE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** D-32 · el día del colaborador: lo suyo, por vencimiento y con acceso directo a cada cosa. */
export function MiDia({ asuntos, hoy }: { asuntos: Asunto[]; hoy: string }) {
  if (!asuntos.length) return null;
  const { visibles, resto } = recortar(ordenarMiDia(asuntos, hoy));
  return (
    <section className={s.queue} aria-labelledby="mi-dia">
      <h3 id="mi-dia">Mi día</h3>
      {GRUPOS.map(({ id, titulo }) => {
        const del = visibles.filter((a) => a.grupo === id);
        if (!del.length) return null;
        return (
          <div key={id} className={`${s.grupo} ${id === "vencido" ? s.vencido : ""}`}>
            <h4>{titulo}</h4>
            {del.map((a) => (
              <Link href={a.href} key={a.key} prefetch={false}>
                <span>{a.label}</span>
                <strong>{a.title}</strong>
                {a.dia && id !== "hoy" ? <em className={s.dia}>{fechaCorta(a.dia)}</em> : null}
              </Link>
            ))}
          </div>
        );
      })}
      {resto.length > 0 && (
        <p className={s.resto}>
          Hay más:{" "}
          {resto.map((m, i) => (
            <span key={m.href}>
              {i > 0 ? ", " : ""}
              <Link href={m.href} prefetch={false}>{m.cantidad} en {m.nombre}</Link>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
