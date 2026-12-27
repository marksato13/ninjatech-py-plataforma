import { LayoutGrid, List as ListIcon } from "lucide-react";
import type { AreaItem, DashboardClient, ProjectTypeItem } from "@/lib/api";
import type { ClaveFiltro, FiltrosListado, Vista } from "./datos";
import s from "./listado.module.css";

type Props = {
  estado: string;
  onEstado: (estado: string) => void;
  filtros: FiltrosListado & { vista: Vista };
  onFiltro: (clave: ClaveFiltro, valor: string) => void;
  catalogos: { tipos: ProjectTypeItem[]; clientes: DashboardClient[]; areas: AreaItem[] };
};

/** Estado, tipo, cliente, área y vista. Todo queda en la dirección. */
export function FiltrosProyectos({ estado, onEstado, filtros, onFiltro, catalogos }: Props) {
  return (
    <>
      <label className="form-field form-field--inline">Estado
        <select value={estado} onChange={(e) => onEstado(e.target.value)}>
          <option value="all">Todos los estados</option>
          <option value="ongoing">En curso</option>
          <option value="planning">Planificación</option>
          <option value="active">Activo</option>
          <option value="paused">En pausa</option>
          <option value="completed">Completado</option>
        </select>
      </label>
      <label className="form-field form-field--inline">Tipo
        <select value={filtros.tipo} onChange={(e) => onFiltro("tipo", e.target.value)}>
          <option value="all">Todos los tipos</option>
          {catalogos.tipos.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="form-field form-field--inline">Cliente
        <select value={filtros.cliente} onChange={(e) => onFiltro("cliente", e.target.value)}>
          <option value="all">Todos los clientes</option>
          {catalogos.clientes.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
        </select>
      </label>
      <label className="form-field form-field--inline">Área
        <select value={filtros.area} onChange={(e) => onFiltro("area", e.target.value)}>
          <option value="all">Todas las áreas</option>
          {catalogos.areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
        </select>
      </label>
      <div className={s.vistas} role="group" aria-label="Vista">
        <button type="button" className={s.vista} onClick={() => onFiltro("vista", "list")} title="Vista lista" aria-label="Vista lista" aria-pressed={filtros.vista === "list"}>
          <ListIcon size={15} aria-hidden />
        </button>
        <button type="button" className={s.vista} onClick={() => onFiltro("vista", "kanban")} title="Vista Kanban" aria-label="Vista Kanban" aria-pressed={filtros.vista === "kanban"}>
          <LayoutGrid size={15} aria-hidden />
        </button>
      </div>
    </>
  );
}
