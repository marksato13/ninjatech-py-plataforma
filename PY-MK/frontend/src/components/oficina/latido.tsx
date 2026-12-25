"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { enviarLatido } from "@/lib/api/oficina";
import { hasSession } from "@/lib/auth";

/** Cada cuánto se avisa de que seguimos aquí.
 *
 *  Cuarenta y cinco segundos contra una ventana de tres minutos en el
 *  servidor: caben cuatro latidos perdidos antes de que a alguien se le dé por
 *  fuera, así que un bache de red no lo saca de la planta. */
const CADA = 45_000;

/** Manda «sigo aquí, y estoy en esta pantalla» mientras el panel esté abierto.
 *
 *  Va en el layout y no en la oficina a propósito: si solo latiera la pantalla
 *  de la oficina, aparecería en la planta únicamente quien la tuviera abierta,
 *  que es justo al revés de lo que hace falta.
 *
 *  No dibuja nada. No guarda por dónde pasó nadie: manda la ruta, el servidor
 *  la traduce a un estado y la tira.
 */
export function Latido() {
  const ruta = usePathname();
  // En una ref y no en las dependencias del reloj: cambiar de pantalla debe
  // mandar un latido, no reiniciar la cuenta. Si no, quien navega a menudo no
  // llegaría nunca a mandar el periódico y desaparecería de la planta.
  const rutaActual = useRef(ruta);

  useEffect(() => {
    if (!hasSession()) return;

    let vivo = true;
    const latir = () => {
      if (!vivo || document.visibilityState === "hidden") return;
      // Si falla, no se avisa: es información de adorno y un error en la
      // consola cada 45 segundos sería peor que no saber quién está.
      void enviarLatido(rutaActual.current ?? "/dashboard").catch(() => {});
    };

    latir();
    const reloj = window.setInterval(latir, CADA);
    // Al volver a la pestaña se late enseguida, sin esperar al siguiente
    // turno: si no, quien vuelve tarda hasta 45 segundos en reaparecer.
    document.addEventListener("visibilitychange", latir);

    return () => {
      vivo = false;
      window.clearInterval(reloj);
      document.removeEventListener("visibilitychange", latir);
    };
  }, []);

  // El cambio de pantalla se manda aparte, para que el estado siga a la
  // navegación sin esperar al reloj. Aquí también se actualiza la ref, que es
  // lo que leerá el siguiente latido periódico.
  useEffect(() => {
    rutaActual.current = ruta;
    if (!hasSession() || document.visibilityState === "hidden") return;
    void enviarLatido(ruta ?? "/dashboard").catch(() => {});
  }, [ruta]);

  return null;
}
