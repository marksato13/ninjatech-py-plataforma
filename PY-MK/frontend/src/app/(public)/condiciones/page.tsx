import Link from "next/link";

import { PublicSite } from "@/components/public/public-site";
import { metadatosDePagina } from "@/lib/sitio";

export const metadata = metadatosDePagina(
  "/condiciones",
  "Condiciones de uso",
  "Quién puede acceder a Ninja Tech, cómo se asignan los permisos y cómo reportar problemas de acceso.",
);

export default function CondicionesPage() {
  return (
    <PublicSite>
      <article className="aviso-acceso">
        <h1>Condiciones de uso</h1>
        <p>
          El portal de Ninja Tech está destinado a clientes, aliados y miembros del
          equipo con una cuenta autorizada. Usa únicamente la cuenta que te asignaron.
        </p>
        <h2>Cómo entrar</h2>
        <p>
          Si debes configurar una contraseña inicial, completa ese paso primero.
          Para usar Google necesitas una cuenta activa en Ninja Tech con el mismo
          correo verificado. Entrar con Google no crea una cuenta ni otorga permisos
          adicionales. También puedes usar tu contraseña de Ninja Tech.
        </p>
        <h2>Qué puedes consultar y hacer</h2>
        <p>
          Tu rol, tu organización y las asignaciones de trabajo determinan las
          funciones y los datos a los que puedes acceder. Utiliza solo la información
          autorizada para tus tareas. Si ves datos que no te corresponden, evita
          copiarlos o compartirlos y avisa al equipo.
        </p>
        <h2>Cómo proteger tu cuenta</h2>
        <p>
          Mantén en privado tus contraseñas, códigos y enlaces de recuperación.
          Cierra sesión al terminar en un dispositivo compartido. Si detectas un
          ingreso desconocido o necesitas ayuda, escribe a{" "}
          <a href="mailto:ninjatecht@gmail.com">ninjatecht@gmail.com</a> sin incluir
          credenciales.
        </p>
        <p>
          Consulta cómo se trata tu información en la{" "}
          <Link href="/privacidad">política de privacidad del acceso</Link>.
        </p>
        <Link href="/login">Volver al inicio de sesión</Link>
      </article>
    </PublicSite>
  );
}
