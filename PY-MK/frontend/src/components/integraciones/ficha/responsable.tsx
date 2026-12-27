import type { DashboardUser } from "@/lib/api";

import { BloqueCaido } from "./bloque-caido";
import type { Consulta } from "./consulta";

type Props = {
  valor: number | null | undefined;
  onChange: (id: number | null) => void;
  usuarios: Consulta<DashboardUser[]>;
};

/**
 * Quién responde por la consola. Si la lista del equipo no carga, el campo se bloquea y
 * ofrece reintentar: elegir «Sin responsable» por no ver a nadie quitaría al actual.
 */
export function CampoResponsable({ valor, onChange, usuarios }: Props) {
  const lista = usuarios.data ?? [];
  const sinLista = usuarios.isLoading || usuarios.isError;
  return (
    <div className="form-field">
      <label className="form-field">
        <span className="form-label">Responsable</span>
        <select disabled={sinLista} value={valor || ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
          <option value="">{usuarios.isLoading ? "Cargando el equipo…" : usuarios.isError ? "No se pudo cargar el equipo" : "Sin responsable"}</option>
          {lista.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
        </select>
      </label>
      {usuarios.isError ? (
        <BloqueCaido que="los miembros del equipo" error={usuarios.error} onRetry={() => void usuarios.refetch()} retrying={usuarios.isFetching} />
      ) : null}
    </div>
  );
}
