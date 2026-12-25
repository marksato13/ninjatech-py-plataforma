import d from "./directorio.module.css";
import { availLabel } from "./ficha";

export function Disponibilidad({ status }: { status?: string | null }) {
  return <span className={d.disponibilidad} data-estado={(status ?? "").toLowerCase()}>{availLabel(status)}</span>;
}
