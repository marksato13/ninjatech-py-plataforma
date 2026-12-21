import Link from "next/link";

import { PublicSite } from "@/components/public/public-site";
import { metadatosDePagina } from "@/lib/sitio";

export const metadata = metadatosDePagina(
  "/privacidad",
  "Política de privacidad del acceso",
  "Cómo usa Ninja Tech los datos de inicio de sesión y cómo solicitar la desvinculación de Google.",
);

export default function PrivacidadPage() {
  return (
    <PublicSite>
      <article className="aviso-acceso">
        <h1>Política de privacidad del acceso</h1>
        <p>
          Ninja Tech usa los datos de acceso para verificar tu identidad, aplicar los
          permisos de tu cuenta y registrar los ingresos al portal. Puedes entrar con
          tu contraseña de Ninja Tech o elegir Google cuando esté disponible.
        </p>
        <h2>Si usas Google</h2>
        <p>
          Al mostrar el botón de acceso, tu navegador se conecta a Google. Si continúas,
          Google envía a Ninja Tech una credencial de identidad. Verificamos su validez,
          el identificador único de tu cuenta, tu correo verificado y, cuando corresponde,
          el dominio de tu organización. La credencial puede incluir tu nombre y foto.
          No los copiamos a tu perfil.
        </p>
        <p>
          Google gestiona la autenticación según su{" "}
          <a href="https://policies.google.com/privacy?hl=es">política de privacidad</a>.
          Ninja Tech no recibe tu contraseña de Google ni solicita acceso a Gmail,
          Drive o tus contactos.
        </p>
        <h2>Qué queda registrado</h2>
        <p>
          En el primer ingreso correcto con Google guardamos su identificador junto
          a tu cuenta existente para reconocerte en el futuro. Actualizamos la fecha
          del último acceso y registramos el ingreso en la auditoría con la fecha y los
          identificadores internos de tu usuario y organización. Ese evento no incluye
          la credencial de Google. El servidor procesa tu dirección IP para limitar
          intentos de ingreso y puede incluirla en sus registros de acceso.
        </p>
        <h2>Tu sesión y tus opciones</h2>
        <p>
          El navegador guarda la sesión y el perfil de Ninja Tech en este dispositivo.
          Al cerrar sesión se retiran esos datos del navegador. Tu sesión de Google y
          el vínculo con Ninja Tech se mantienen.
        </p>
        <p>
          Para solicitar acceso, corrección, eliminación de datos o la desvinculación
          de Google, escribe a{" "}
          <a href="mailto:ninjatecht@gmail.com">ninjatecht@gmail.com</a>.
          No envíes contraseñas ni códigos. También puedes revisar las{" "}
          <a href="https://myaccount.google.com/connections">conexiones de tu cuenta de Google</a>.
        </p>
        <Link href="/login">Volver al inicio de sesión</Link>
      </article>
    </PublicSite>
  );
}
