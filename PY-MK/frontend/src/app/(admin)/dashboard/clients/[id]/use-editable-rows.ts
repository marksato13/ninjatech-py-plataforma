import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Filas que se editan en la propia tabla. Lo guardado va a la caché, para que siga ahí al volver
 * a la ficha; lo escrito sin guardar se queda en la pantalla.
 */
export function useEditableRows<T extends { id: number }>(queryKey: readonly unknown[], saved: T[]) {
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<Record<number, Partial<T>>>({});

  async function store(change: (rows: T[]) => T[]) {
    // Una lectura en curso traería la lista de antes del cambio.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<T[]>(queryKey, (rows) => change(rows ?? saved));
  }

  function forget(id: number) {
    setEdits((all) => {
      const rest = { ...all };
      delete rest[id];
      return rest;
    });
  }

  return {
    rows: saved.map((row) => ({ ...row, ...edits[row.id] })),
    edit: (id: number, change: Partial<T>) => setEdits((all) => ({ ...all, [id]: { ...all[id], ...change } })),
    added: (row: T) => store((rows) => [...rows, row]),
    updated: async (row: T) => { await store((rows) => rows.map((item) => item.id === row.id ? row : item)); forget(row.id); },
    removed: async (id: number) => { await store((rows) => rows.filter((item) => item.id !== id)); forget(id); },
  };
}

export type EditableRows<T extends { id: number }> = ReturnType<typeof useEditableRows<T>>;
