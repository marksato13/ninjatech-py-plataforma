import { Suspense } from "react";
import Link from "next/link";

import { LoginForm } from "@/components/dashboard/login-form";
import { HomeScene } from "@/components/public/home-scenes";
import { PublicSite } from "@/components/public/public-site";
import { metadatosDePagina } from "@/lib/sitio";

export const metadata = {
  ...metadatosDePagina("/login", "Ingresar", "Acceso al panel de Ninja Tech."),
  robots: { index: false, follow: false },
};

// Sin cifras ni sellos decorativos: «99.9 % uptime», «SOC» e «ISO 27001» no tenían respaldo.
// La escena va quieta (solo póster): aquí la tarea es entrar, no mirar.
export default function LoginPage() {
  return (
    <PublicSite>
      <section className="apertura acceso-pagina" aria-labelledby="acceso-titulo">
        <div className="envoltura">
          <div className="acceso-presentacion">
            <HomeScene name="portada" still />
            <p>
              Ingresa con el correo registrado en Ninja Tech. Según tus permisos,
              entrarás al panel del equipo, al portal de clientes o a los proyectos
              que compartimos contigo como aliado.
            </p>
          </div>
          <div className="acceso-formulario">
            <h1 id="acceso-titulo">Inicia sesión</h1>
            <div className="acceso-tarjeta">
              <Suspense fallback={<p className="state-panel">Cargando…</p>}>
                <LoginForm />
              </Suspense>
            </div>
            <nav className="nota" aria-label="Información sobre el acceso">
              <Link href="/privacidad">Privacidad</Link> ·{" "}
              <Link href="/condiciones">Condiciones de uso</Link>
            </nav>
            <p className="nota">
              ¿Aún no trabajas con nosotros? <Link href="/contacto">Agenda una reunión</Link>.
            </p>
          </div>
        </div>
      </section>
    </PublicSite>
  );
}
