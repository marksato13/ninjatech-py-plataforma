import type { MetadataRoute } from "next";

import { SITIO_DESCRIPCION, SITIO_NOMBRE } from "@/lib/sitio";

/**
 * D-46 · para instalar la plataforma en el celular con su icono y su nombre. El inicio es
 * el acceso: desde ahí cada persona llega a su panel o a su portal.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITIO_NOMBRE,
    short_name: SITIO_NOMBRE,
    description: SITIO_DESCRIPCION,
    lang: "es",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    background_color: "#060D18",
    theme_color: "#060D18",
    icons: [
      { src: "/icons/icono-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icono-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icono-enmascarable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
