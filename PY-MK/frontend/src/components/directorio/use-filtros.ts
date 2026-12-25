import { useMemo, useRef, useState } from "react";

import type { CollaboratorProfile, DashboardUser } from "@/lib/api";

const unicos = (valores: (string | null | undefined)[]) =>
  [...new Set(valores.filter((valor): valor is string => Boolean(valor)))].sort((a, b) => a.localeCompare(b, "es"));

export function useFiltros(profiles: CollaboratorProfile[], usersById: Record<number, DashboardUser>) {
  const [avail, setAvail] = useState("");
  const [seniority, setSeniority] = useState("");
  const [area, setArea] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const buscador = useRef<HTMLInputElement>(null);

  const seniorityOptions = useMemo(() => unicos(profiles.map((p) => p.seniority)), [profiles]);
  const areaOptions = useMemo(() => unicos(profiles.map((p) => p.area)), [profiles]);
  const skillOptions = useMemo(() => unicos(profiles.flatMap((p) => p.approved_skills ?? [])), [profiles]);

  const texto = busqueda.trim().toLocaleLowerCase("es");
  const filtered = useMemo(() =>
    profiles.filter((p) => {
      if (texto) {
        const user = usersById[p.user_id];
        const pajar = [user?.full_name, p.full_name, user?.email, p.position_title, p.area]
          .filter(Boolean).join(" ").toLocaleLowerCase("es");
        if (!pajar.includes(texto)) return false;
      }
      if (avail && (p.availability_status ?? "").toLowerCase() !== avail) return false;
      if (seniority && p.seniority !== seniority) return false;
      if (area && p.area !== area) return false;
      return skills.every((skill) => p.approved_skills?.includes(skill));
    }),
  [profiles, usersById, texto, avail, seniority, area, skills]);

  // La búsqueda va aparte: tiene su propio campo visible.
  const activos = [avail, seniority, area].filter(Boolean).length + skills.length;

  function limpiar() {
    setBusqueda("");
    setAvail("");
    setSeniority("");
    setArea("");
    setSkills([]);
    buscador.current?.focus();
  }

  return {
    avail, setAvail, seniority, setSeniority, area, setArea, skills, setSkills, busqueda, setBusqueda, buscador,
    seniorityOptions, areaOptions, skillOptions, filtered, activos, hayFiltros: activos > 0 || texto.length > 0, limpiar,
  };
}

export type Filtros = ReturnType<typeof useFiltros>;
