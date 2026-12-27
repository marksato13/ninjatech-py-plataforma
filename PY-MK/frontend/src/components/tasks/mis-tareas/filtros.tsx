type Props = {
  admin: boolean;
  verEquipo: boolean;
  onVerEquipo: (equipo: boolean) => void;
  estado: string;
  onEstado: (estado: string) => void;
  proyectos: Map<number, string>;
  proyecto: number | null;
  onProyecto: (proyecto: number | null) => void;
};

/** Alcance, estado y proyecto de las tareas internas. El estado también filtra los issues. */
export function FiltrosTareas({ admin, verEquipo, onVerEquipo, estado, onEstado, proyectos, proyecto, onProyecto }: Props) {
  return (
    <div className="panel-actions">
      {admin && (
        <select aria-label="Alcance de las tareas" value={verEquipo ? "team" : "mine"} onChange={(e) => onVerEquipo(e.target.value === "team")}>
          <option value="mine">Asignadas a mí</option>
          <option value="team">Todas las tareas internas</option>
        </select>
      )}
      <select aria-label="Filtrar por estado" value={estado} onChange={(e) => onEstado(e.target.value)}>
        <option value="">Todos los estados</option>
        <option value="pending">Pendientes</option>
        <option value="in_progress">En curso</option>
        <option value="done">Hechas</option>
      </select>
      {proyectos.size > 1 && (
        <select
          aria-label="Filtrar las tareas internas por proyecto"
          value={proyecto ?? ""}
          onChange={(e) => onProyecto(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">Todos los proyectos</option>
          {[...proyectos].map(([id, nombre]) => (
            <option key={id} value={id}>{nombre}</option>
          ))}
        </select>
      )}
    </div>
  );
}
