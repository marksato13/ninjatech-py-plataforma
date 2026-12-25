import { useQuery } from "@tanstack/react-query";

import { Avatar } from "@/components/ui/avatar";
import { requestBlob } from "@/lib/api/client";

const RUTA_FOTO = /^\/api\/v1(\/collaborators\/\d+\/photo(?:\?v=\w+)?)$/;

function comoDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * La foto subida exige sesión, y una etiqueta `img` no puede mandar la cabecera
 * que el servidor pide junto a la cookie: se descarga por la API. Una dirección
 * externa se muestra tal cual.
 */
export function FotoFicha({ name, photo, size }: { name: string; photo?: string | null; size: "sm" | "lg" | "xxl" }) {
  const path = RUTA_FOTO.exec(photo ?? "")?.[1];
  const { data } = useQuery({
    queryKey: ["collaborator-photo", path],
    queryFn: async () => comoDataUrl(await requestBlob(path!)),
    enabled: Boolean(path),
    // Cada foto nueva trae otra dirección: la misma no cambia nunca.
    staleTime: Infinity,
    retry: false,
  });
  return <Avatar name={name} size={size} photo={path ? data : photo} />;
}
