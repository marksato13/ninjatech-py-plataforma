"use client";

import { useQuery } from "@tanstack/react-query";

import { RequisitosNivel } from "@/components/formacion/requisitos-nivel";
import { clasificarFallo } from "@/components/ordenes/estado-detalle";
import { ErrorState } from "@/components/ui/query-state";
import { fecha } from "@/components/portal/etiquetas";
import { getMiProgreso, getNiveles } from "@/lib/api";
import { QK } from "@/lib/query-keys";

const DIFICULTAD = ["", "Básica", "Intermedia", "Difícil"];
const CALIDAD = ["", "Cumple", "Buena", "Excelente"];

export function MiNivel() {
  const q = useQuery({ queryKey: QK.miProgreso(), queryFn: getMiProgreso, retry: false });
  const niveles = useQuery({ queryKey: QK.niveles(), queryFn: getNiveles, retry: false });

  // Solo se repite la consulta del progreso. Los nombres de los niveles, si fallan,
  // se sustituyen por «Nivel N» y no merecen un aviso propio.
  if (q.error) {
    const fallo = clasificarFallo(q.error);
    return (
      <ErrorState onRetry={fallo === "conexion" ? () => void q.refetch() : undefined} retrying={q.isFetching}>
        {fallo === "sesion" ? "Tu sesión terminó. Vuelve a entrar para ver tu nivel."
          : fallo === "no-encontrado" ? "Tu nivel no está disponible para tu cuenta."
            : "No se pudo cargar tu nivel por un problema de conexión."}
      </ErrorState>
    );
  }
  if (!q.data) return <div className="state-panel" role="status">Cargando…</div>;
  const p = q.data;
  const nombre = (n: number) => niveles.data?.find((x) => x.numero === n)?.nombre ?? `Nivel ${n}`;

  return (
    <div className="page-stack">
      <article className="panel">
        <div className="panel-head">
          <div><p className="eyebrow">Nivel {p.level.numero}</p><h3>{p.level.nombre}</h3></div>
          <strong>{p.points} puntos</strong>
        </div>
        <p className="muted-small" style={{ marginTop: 0 }}>{p.level.descripcion}</p>
        {p.next_level ? <h4>Para llegar a {p.next_level.nombre}</h4> : null}
        <RequisitosNivel progreso={p} />
        {p.can_promote ? (
          <p role="status"><strong>Cumples todo.</strong> Un administrador revisará tu ascenso.</p>
        ) : null}
        <p className="muted-small" style={{ marginBottom: 0 }}>
          Suman las tareas que un administrador valida, tus habilidades y certificaciones verificadas y los módulos de
          estudio validados. Tu progreso lo ven solo los administradores y tú.
        </p>
      </article>

      <article className="panel">
        <div className="panel-head"><div><p className="eyebrow">Reconocimientos</p><h3>Logros</h3></div></div>
        <ul className="m-0 grid list-none gap-2 p-0">
          {p.achievements.map((l) => (
            <li key={l.code} className="flex flex-wrap justify-between gap-2">
              <span>{l.nombre}</span>
              <span className="muted-small">{l.conseguido ? "Conseguido" : "Pendiente"}</span>
            </li>
          ))}
        </ul>
      </article>

      <article className="panel">
        <div className="panel-head"><div><p className="eyebrow">Tareas</p><h3>Lo que te han validado</h3></div></div>
        {p.reviews.length === 0 ? (
          <div className="empty-state">Todavía nada. Marca una tarea como hecha y un administrador la validará.</div>
        ) : null}
        <ul className="m-0 grid list-none gap-3 p-0">
          {p.reviews.map((r) => (
            <li key={r.id} className="[overflow-wrap:anywhere]">
              <strong>{r.title}</strong>
              <div className="muted-small">
                {DIFICULTAD[r.difficulty]}, {CALIDAD[r.quality].toLowerCase()}, {r.points} puntos
              </div>
              {r.feedback ? <p style={{ margin: "4px 0 0" }}>{r.feedback}</p> : null}
            </li>
          ))}
        </ul>
      </article>

      {p.history.length > 0 ? (
        <article className="panel">
          <div className="panel-head"><div><p className="eyebrow">Historial</p><h3>Tus cambios de nivel</h3></div></div>
          <ul className="m-0 grid list-none gap-2 p-0">
            {p.history.map((h) => (
              <li key={h.created_at} className="[overflow-wrap:anywhere]">
                <strong>{nombre(h.level)}</strong>{" "}
                <span className="muted-small">{fecha(h.created_at)}</span>
                {h.note ? <div>{h.note}</div> : null}
              </li>
            ))}
          </ul>
        </article>
      ) : null}
    </div>
  );
}
