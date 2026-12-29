"use client";

import { useEffect } from "react";

/**
 * D-46 · registra el trabajador que muestra la página sin conexión. Solo en producción: en
 * desarrollo estorbaría a la recarga en caliente. `updateViaCache: "none"` pide siempre la
 * versión nueva de `sw.js` al servidor, sin pasar por la caché del navegador.
 */
export function RegistrarSW() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Sin trabajador la plataforma funciona igual; solo falta la página sin conexión.
    });
  }, []);
  return null;
}
