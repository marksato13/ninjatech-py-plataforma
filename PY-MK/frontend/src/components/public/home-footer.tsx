import Link from "next/link";

/** Pie común de la portada y de las páginas públicas. */
export function HomeFooter() {
  return (
    <footer className="pie">
      <div className="envoltura">
        <span>
          <b translate="no">Ninja Tech</b>. Ciberseguridad, infraestructura y
          desarrollo de software. Perú.
        </span>
        <nav aria-label="Rutas del sitio">
          <Link href="/servicios">Servicios</Link>
          <Link href="/proyectos">Proyectos</Link>
          <Link href="/nosotros">Nosotros</Link>
          <Link href="/contacto">Contacto</Link>
          <Link href="/login">Ingresar</Link>
          <Link href="/privacidad">Privacidad</Link>
          <Link href="/condiciones">Condiciones de uso</Link>
        </nav>
      </div>
    </footer>
  );
}
