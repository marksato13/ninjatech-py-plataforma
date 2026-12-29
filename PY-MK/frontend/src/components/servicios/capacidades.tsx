"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link2, Unlink2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { getServiceCapabilities, setServiceCapability, type ServiceItem } from "@/lib/api";
import { motivo, perdida } from "./datos";

const roles: Record<string, string> = {
  super_admin: "Superadmin", admin: "Admin", collaborator: "Colaborador", partner: "Aliado", client: "Cliente",
};
const levels = [[1, "Lo conozco"], [2, "Lo uso con ayuda"], [3, "Lo uso solo"], [4, "Lo enseño"], [5, "Referente"]] as const;

type Change =
  | { kind: "skills"; id: number; level: number | null }
  | { kind: "profiles"; id: number; linked: boolean };

export function ServiceCapabilitiesEditor({ service, editable, onClose }: {
  service: ServiceItem; editable: boolean; onClose: () => void;
}) {
  const [skill, setSkill] = useState("");
  const [level, setLevel] = useState(3);
  const [person, setPerson] = useState("");
  const [profileSearch, setProfileSearch] = useState("");
  const [feedback, setFeedback] = useState("");
  const query = useQuery({
    queryKey: ["serviceCapabilities", service.id], queryFn: () => getServiceCapabilities(service.id), gcTime: 0,
  });
  const change = useMutation({
    mutationFn: (item: Change) => setServiceCapability(service.id, item),
    onSuccess: async (_, item) => {
      setFeedback(item.kind === "skills"
        ? item.level === null ? "Habilidad desvinculada" : "Habilidad guardada"
        : item.linked ? "Perfil vinculado" : "Perfil desvinculado");
      if (item.kind === "skills") setSkill("");
      else setPerson("");
      await query.refetch();
    },
  });
  const apply = (item: Change) => {
    setFeedback("");
    change.mutate(item);
  };
  const blocked = change.isPending || query.isFetching;
  const data = perdida(query) ? undefined : query.data;
  const required = data?.skills.filter((item) => item.minimum_level !== null) ?? [];
  const term = profileSearch.trim().toLocaleLowerCase("es");
  const candidates = (data?.profiles ?? []).filter((item) => item.active && !item.linked &&
    (!term || [item.name, roles[item.role]].some((value) => value?.toLocaleLowerCase("es").includes(term))));

  return (
    <Modal isOpen size="advanced" title={`Capacidades de ${service.title}`} onClose={() => { if (!change.isPending) onClose(); }}>
      {perdida(query) ? (
        <p role="alert">No se pudieron cargar las capacidades. <Button variant="link" onClick={() => void query.refetch()}>Reintentar</Button></p>
      ) : !data ? <Skeleton label="Cargando capacidades" /> : (
        <div className="grid gap-5">
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <section aria-label="Habilidades requeridas" className="panel grid min-w-0 gap-3">
              <h4>Habilidades requeridas</h4>
              {required.length === 0 && <p className="muted-small">No hay habilidades vinculadas.</p>}
              {required.length > 0 && <ul className="grid gap-2">
                {required.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span><strong>{item.name}</strong> <span className="badge">Nivel {item.minimum_level}</span>
                    {!item.active && <span className="muted-small"> Inactiva</span>}</span>
                  {editable && <Button variant="ghost" disabled={blocked} aria-label={`Desvincular habilidad ${item.name}`}
                    onClick={() => apply({ kind: "skills", id: item.id, level: null })}><Unlink2 size={15} aria-hidden="true" />Quitar</Button>}
                </li>)}
              </ul>}
              {editable && <div className="entity-form">
                <label className="form-field">Habilidad
                  <select aria-label="Habilidad" value={skill} onChange={(event) => {
                    const id = event.target.value;
                    setSkill(id);
                    setLevel(data.skills.find((item) => String(item.id) === id)?.minimum_level ?? 3);
                  }}>
                    <option value="">Selecciona una habilidad</option>
                    {data.skills.filter((item) => item.active).map((item) =>
                      <option key={item.id} value={item.id}>{item.name}{item.minimum_level !== null ? " · vinculada" : ""}</option>)}
                  </select>
                </label>
                <label className="form-field">Nivel mínimo
                  <select aria-label="Nivel mínimo" value={level} onChange={(event) => setLevel(Number(event.target.value))}>
                    {levels.map(([id, label]) => <option key={id} value={id}>{id} · {label}</option>)}
                  </select>
                </label>
                <Button variant="secondary" disabled={blocked || !skill} onClick={() => apply({ kind: "skills", id: Number(skill), level })}>
                  <Link2 size={15} aria-hidden="true" />Guardar habilidad
                </Button>
              </div>}
            </section>
            <section aria-label="Perfiles vinculados" className="panel grid min-w-0 gap-3">
              <h4>Perfiles vinculados</h4>
              {data.profiles === null ? <p className="muted-small">Se requiere acceso a Usuarios para consultar los perfiles.</p> : <>
                <p className="muted-small">El vínculo registra quién puede atender el servicio. La cobertura usa habilidades aprobadas.</p>
                {!data.profiles.some((item) => item.linked) && <p className="muted-small">No hay perfiles vinculados.</p>}
                <ul className="grid gap-2">
                  {data.profiles.filter((item) => item.linked).map((item) => {
                    const active = required.filter((req) => req.active);
                    const evidence = item.approved_levels;
                    const matches = evidence && active.filter((req) => (evidence[req.id] ?? 0) >= (req.minimum_level ?? 1));
                    return <li key={item.id} className="grid gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span><strong>{item.name}</strong> <span className="badge">{roles[item.role] ?? item.role}</span></span>
                        {editable && <Button variant="ghost" disabled={blocked} aria-label={`Desvincular perfil ${item.name}`}
                          onClick={() => apply({ kind: "profiles", id: item.id, linked: false })}><Unlink2 size={15} aria-hidden="true" />Quitar</Button>}
                      </div>
                      {!item.active ? <span className="muted-small">Perfil no disponible para nuevas asignaciones</span>
                        : evidence && matches && active.length > 0 && <>
                          <span className="muted-small">{matches.length} de {active.length} habilidades requeridas acreditadas</span>
                          <ul className="pl-4">
                            {active.map((req) => <li key={req.id} className="muted-small">
                              {req.name} · mínimo {req.minimum_level} · {evidence[req.id] ? `nivel aprobado ${evidence[req.id]}` : "sin nivel aprobado"}
                            </li>)}
                          </ul>
                        </>}
                    </li>;
                  })}
                </ul>
                {editable && <div className="entity-form">
                  <label className="form-field">Buscar perfil
                    <input type="search" value={profileSearch} onChange={(event) => { setProfileSearch(event.target.value); setPerson(""); }} />
                  </label>
                  <label className="form-field">Perfil
                    <select aria-label="Perfil" value={person} onChange={(event) => setPerson(event.target.value)}>
                      <option value="">Selecciona un perfil</option>
                      {candidates.map((item) => <option key={item.id} value={item.id}>{item.name} · {roles[item.role] ?? item.role}</option>)}
                    </select>
                  </label>
                  <Button variant="secondary" disabled={blocked || !person}
                    onClick={() => apply({ kind: "profiles", id: Number(person), linked: true })}>
                    <Link2 size={15} aria-hidden="true" />Vincular perfil
                  </Button>
                </div>}
              </>}
            </section>
          </div>
          {feedback && <p role="status">{feedback}</p>}
          {change.isError && <p role="alert">{motivo(change.error, "No se pudo guardar el vínculo. Inténtalo otra vez.")}</p>}
        </div>
      )}
    </Modal>
  );
}
