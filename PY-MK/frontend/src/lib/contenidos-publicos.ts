/**
 * Inventario de lo que se publica en la web y desde dónde se cambia (20-P-12).
 *
 * Es un mapa, no un editor: cada entrada editable enlaza a la pantalla que ya
 * existe. `tests/contenidos.mjs` exige que toda página pública figure aquí.
 */

export type ContenidoPublico = {
  id: string;
  nombre: string;
  detalle: string;
  /** Páginas públicas donde aparece. */
  paginas: readonly string[];
};

export type ContenidoEditable = ContenidoPublico & {
  /** Roles a los que la API deja guardar el cambio. */
  roles: readonly ("super_admin" | "admin")[];
  editor: { href: string; texto: string };
};

export type ContenidoEnCodigo = ContenidoPublico & {
  /** Archivo o carpeta, relativo a `PY-MK/frontend`. */
  archivo: string;
};

export const EDITABLES: readonly ContenidoEditable[] = [
  {
    id: "servicios",
    nombre: "Servicios que se pueden solicitar",
    detalle: "Un servicio ya creado no se puede corregir desde el panel. El super admin tiene que eliminarlo para volver a crearlo.",
    paginas: ["/servicios"],
    roles: ["super_admin", "admin"],
    editor: { href: "/dashboard/services", texto: "Abrir Servicios" },
  },
  {
    id: "destacados",
    nombre: "Servicios destacados",
    detalle: "Selección, orden, pósteres y animaciones. Cada cambio se publica al guardarlo.",
    paginas: ["/", "/servicios"],
    roles: ["super_admin"],
    editor: { href: "/dashboard/services#homepage-manager", texto: "Editar destacados" },
  },
  {
    id: "menu",
    nombre: "Menú del sitio",
    detalle: "Qué enlaces ve el visitante. Está en la pestaña Sitio web del editor de menús.",
    paginas: ["/", "/servicios", "/proyectos", "/nosotros", "/contacto"],
    roles: ["super_admin"],
    editor: { href: "/dashboard/settings/menus", texto: "Editar menú" },
  },
];

export const EN_CODIGO: readonly ContenidoEnCodigo[] = [
  {
    id: "portada",
    nombre: "Textos de la portada",
    detalle: "Titulares, escenas y llamadas a la acción.",
    paginas: ["/"],
    archivo: "src/app/(public)/page.tsx",
  },
  {
    id: "areas",
    nombre: "Áreas y descripción de sus servicios",
    detalle: "Es una lista distinta del catálogo que se edita en Servicios.",
    paginas: ["/servicios", "/proyectos", "/nosotros"],
    archivo: "src/lib/areas-publicas.ts",
  },
  {
    id: "proyectos",
    nombre: "Proyectos y su nivel de evidencia",
    detalle: "Un caso de cliente requiere permiso por escrito antes de publicarse.",
    paginas: ["/proyectos"],
    archivo: "src/lib/portafolio.ts",
  },
  {
    id: "casos",
    nombre: "Casos destacados",
    detalle: "Solo aparecen los que llevan una referencia de aprobación.",
    paginas: ["/"],
    archivo: "src/lib/editorial-highlights.ts",
  },
  {
    id: "nosotros",
    nombre: "Página Nosotros",
    detalle: "Presentación del equipo y forma de trabajo.",
    paginas: ["/nosotros"],
    archivo: "src/app/(public)/nosotros/page.tsx",
  },
  {
    id: "contacto",
    nombre: "Página Contacto",
    detalle: "Textos que acompañan al formulario.",
    paginas: ["/contacto"],
    archivo: "src/app/(public)/contacto/page.tsx",
  },
  {
    id: "colabora",
    nombre: "Página Colabora",
    detalle: "Solo existe si la función está activada en la instalación.",
    paginas: ["/colabora"],
    archivo: "src/app/(public)/colabora/page.tsx",
  },
  {
    id: "privacidad",
    nombre: "Política de privacidad",
    detalle: "Texto legal.",
    paginas: ["/privacidad"],
    archivo: "src/app/(public)/privacidad/page.tsx",
  },
  {
    id: "condiciones",
    nombre: "Condiciones de uso",
    detalle: "Texto legal.",
    paginas: ["/condiciones"],
    archivo: "src/app/(public)/condiciones/page.tsx",
  },
  {
    id: "redes",
    nombre: "Redes sociales del pie",
    detalle: "Solo se muestran las que tienen dirección. El pie de las páginas principales no las incluye.",
    paginas: ["/colabora"],
    archivo: "src/lib/marketing.ts",
  },
  {
    id: "buscadores",
    nombre: "Nombre y descripción para buscadores",
    detalle: "Son los generales del sitio. Cada página define además su título y su descripción.",
    paginas: ["/", "/servicios", "/proyectos", "/nosotros", "/contacto"],
    archivo: "src/lib/sitio.ts",
  },
];