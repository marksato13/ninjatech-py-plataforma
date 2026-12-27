"use client";

import { notFound, useParams } from "next/navigation";

import { FichaConsola } from "@/components/integraciones/ficha/ficha-consola";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { rutaDisponible } from "@/lib/capsulas";

export default function IntegrationDetailPage() {
  // La ruta de detalle tiene que apagarse con la cápsula: rutaDisponible compara por
  // prefijo, pero solo sirve si la página la llama.
  if (!rutaDisponible("/dashboard/integrations")) notFound();
  const params = useParams();
  const sesion = getStoredUser();
  return <FichaConsola integrationId={Number(params?.id)} esAdmin={sesion ? isAdminRole(sesion.role) : false} />;
}
