import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Modal } from "@/components/ui/modal";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { createDevice, type DeviceItem } from "@/lib/api";

import { cambios, FICHA_VACIA, useRefrescarEquipos, type Referencias } from "./datos";
import { FormularioEquipo } from "./formulario";

export function AgregarEquipo({ referencias }: { referencias: Referencias }) {
  const refrescar = useRefrescarEquipos();
  const [abierto, setAbierto] = useState(false);
  // Vive fuera del diálogo: cerrarlo sin querer no borra lo escrito.
  const [ficha, setFicha] = useState(FICHA_VACIA);

  const alta = useMutation({
    mutationFn: (datos: typeof FICHA_VACIA) =>
      createDevice({ status: datos.status, ...cambios(FICHA_VACIA, datos) } as Omit<DeviceItem, "id">),
    onSuccess: async (equipo) => {
      setAbierto(false);
      setFicha(FICHA_VACIA);
      await refrescar();
      notifySuccess("Equipo agregado", equipo.hostname);
    },
    onError: (error) => void notifyError("No se pudo agregar", error.message),
  });

  return (
    <>
      <button className="button button-primary" type="button" aria-haspopup="dialog" onClick={() => setAbierto(true)}>
        Agregar equipo
      </button>
      <Modal isOpen={abierto} title="Agregar equipo" onClose={() => setAbierto(false)}>
        <FormularioEquipo ficha={ficha} original={FICHA_VACIA} referencias={referencias} esAdmin
          guardando={alta.isPending} puedeGuardar={Boolean(ficha.hostname.trim())} boton="Agregar"
          onCambio={(campo, valor) => setFicha((f) => ({ ...f, [campo]: valor }))} onGuardar={() => alta.mutate(ficha)} />
      </Modal>
    </>
  );
}
