"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getMisMenus } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { capsulaActiva } from "@/lib/capsulas";
import { EDITABLES, EN_CODIGO, type ContenidoEditable, type ContenidoPublico } from "@/lib/contenidos-publicos";
import { QK } from "@/lib/query-keys";

const RUTA = "/dashboard/contenidos";
const QUIEN = { super_admin: "Super admin", admin: "Admin" } as const;

function Contenido({ item }: { item: ContenidoPublico }) {
  return <>
    <strong>{item.nombre}</strong>
    <div className="muted-small">{item.detalle}</div>
  </>;
}

function Paginas({ rutas }: { rutas: readonly string[] }) {
  // `/colabora` responde 404 con su función apagada: no se ofrece un enlace roto.
  const visibles = rutas.filter((ruta) => ruta !== "/colabora" || capsulaActiva("colabora"));
  if (!visibles.length) return <span className="muted-small">Página desactivada</span>;
  return <span className="flex flex-wrap gap-x-3">
    {visibles.map((ruta) => (
      <a key={ruta} href={ruta} target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center underline underline-offset-4">
        {ruta === "/" ? "Inicio" : ruta}
        <span className="sr-only"> (se abre en una pestaña nueva)</span>
      </a>
    ))}
  </span>;
}

export default function ContenidosPage() {
  const role = getStoredUser()?.role;
  const menus = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000 });

  if (menus.isError) return (
    <div className="state-panel" role="alert">
      <p>No pudimos comprobar tus permisos.</p>
      <Button variant="secondary" onClick={() => void menus.refetch()}>Reintentar</Button>
    </div>
  );
  if (!menus.data) return <Skeleton label="Cargando contenidos" />;

  const { staff, blocked } = menus.data;
  const abre = (ruta: string) => menus.data.role === role && !!staff?.includes(ruta) && !blocked.includes(ruta);
  if ((role !== "super_admin" && role !== "admin") || !abre(RUTA)) return (
    <div className="state-panel" role="alert">
      <p>Esta sección no está disponible para tu perfil.</p>
      <Link className="button button-secondary" href="/dashboard">Volver al inicio</Link>
    </div>
  );

  // El enlace exige el rol que pide la API y que el menú de esa pantalla siga abierto.
  const puedeEditar = (item: ContenidoEditable) => item.roles.includes(role)
    && abre(item.editor.href.startsWith("/dashboard/settings") ? "/dashboard/settings" : "/dashboard/services");

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Contenidos</h2>
          <p className="muted-small">Qué se publica en la web y dónde se cambia. Lo que guardas en estos editores se publica al momento.</p>
        </div>
      </div>

      <article className="panel min-w-0" aria-labelledby="contenidos-panel">
        <h3 id="contenidos-panel">Se edita desde el panel</h3>
        <div className="data-table min-w-0">
          <table className="[overflow-wrap:anywhere]">
            <caption className="sr-only">Contenido público que se edita desde el panel</caption>
            <thead className="max-[1260px]:sr-only"><tr>
              <th scope="col">Contenido</th><th scope="col">Aparece en</th>
              <th scope="col">Quién lo cambia</th><th scope="col">Editor</th>
            </tr></thead>
            <tbody>{EDITABLES.map((item) => (
              <tr key={item.id}>
                <td><Contenido item={item} /></td>
                <td data-label="Aparece en"><Paginas rutas={item.paginas} /></td>
                <td data-label="Quién lo cambia">{item.roles.map((r) => QUIEN[r]).join(" y ")}</td>
                <td data-label="Editor">{puedeEditar(item)
                  ? <Link className="button button-secondary !min-h-11" href={item.editor.href}>{item.editor.texto}</Link>
                  : <span className="muted-small">Sin acceso con tu perfil</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </article>

      <article className="panel min-w-0" aria-labelledby="contenidos-codigo">
        <h3 id="contenidos-codigo">Requiere una nueva versión</h3>
        <p className="muted-small">Estos textos están en el código. Se cambian con un pull request y se ven al publicar la versión.</p>
        <div className="data-table min-w-0">
          <table className="[overflow-wrap:anywhere]">
            <caption className="sr-only">Contenido público escrito en el código</caption>
            <thead className="max-[1260px]:sr-only"><tr>
              <th scope="col">Contenido</th><th scope="col">Aparece en</th><th scope="col">Archivo</th>
            </tr></thead>
            <tbody>{EN_CODIGO.map((item) => (
              <tr key={item.id}>
                <td><Contenido item={item} /></td>
                <td data-label="Aparece en"><Paginas rutas={item.paginas} /></td>
                <td data-label="Archivo"><code>{item.archivo}</code></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </article>
    </section>
  );
}