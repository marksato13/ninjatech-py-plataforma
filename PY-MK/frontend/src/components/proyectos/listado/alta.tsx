import type { ProjectItem } from "@/lib/api";
import { ProjectForm } from "@/components/forms/project-form";
import { Modal } from "@/components/ui/modal";

/** Alta de un proyecto. El formulario guarda por su cuenta y avisa al crear. */
export function AltaProyecto({ abierto, onCerrar, onCreado }: { abierto: boolean; onCerrar: () => void; onCreado: (proyecto: ProjectItem) => void }) {
  return (
    <Modal isOpen={abierto} title="Nuevo proyecto" onClose={onCerrar}>
      <ProjectForm onCreated={(proyecto) => { onCreado(proyecto); onCerrar(); }} />
    </Modal>
  );
}
