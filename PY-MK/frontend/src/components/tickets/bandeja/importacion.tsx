import { exportSupportTicketsXlsx, importSupportTickets } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { motivo } from "./datos";

type Filtros = Parameters<typeof exportSupportTicketsXlsx>[0];

/** Exportar e importar la bandeja en Excel. Solo para administración. */
export function ImportarExportar({ filtros, periodoValido, onImportado }: { filtros: Filtros; periodoValido: boolean; onImportado: () => void }) {
  async function importar(archivo: File | undefined) {
    if (!archivo) return;
    try {
      const result = await importSupportTickets(archivo);
      notifySuccess(`Importados: ${result.created}`);
      onImportado();
    } catch (err) {
      notifyError("No se pudo importar", motivo(err));
    }
  }

  return (
    <>
      <button className="button button-ghost" type="button" disabled={!periodoValido}
        onClick={() => exportSupportTicketsXlsx(filtros).catch((err) => notifyError("No se pudo exportar", motivo(err)))}>
        Exportar XLSX
      </button>
      <label className="button button-secondary">Importar XLSX
        <input hidden type="file" accept=".xlsx,.xls" onChange={(e) => { void importar(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
    </>
  );
}
