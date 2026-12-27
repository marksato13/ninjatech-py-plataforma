"use client";

import { useState } from "react";
import Link from "next/link";

import type { DashboardClient, EstadoSistema, FlujoRamas, Metodologia, PlanSoporte, ProjectItem, SistemaCliente, SistemaIn } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { ESTADO_SISTEMA, FLUJO_RAMAS, METODOLOGIA, PLAN_SOPORTE, STACK_SUGERIDO } from "./etiquetas";
import s from "./ninja-dev.module.css";

type Props = {
  /** Sin sistema: alta. Con sistema: edición (el cliente no se cambia). */
  sistema?: SistemaCliente | null;
  /** Cliente fijo (pestaña de la ficha del cliente). */
  clientId?: number;
  clients: DashboardClient[];
  projects: ProjectItem[];
  saving: boolean;
  onSubmit: (payload: SistemaIn) => void;
};

export function FormSistema({ sistema, clientId, clients, projects, saving, onSubmit }: Props) {
  const [f, setF] = useState({
    client_id: String(sistema?.client_id ?? clientId ?? ""),
    name: sistema?.name ?? "",
    description: sistema?.description ?? "",
    stack: sistema?.stack ?? "",
    repository_url: sistema?.repository_url ?? "",
    methodology: (sistema?.methodology ?? "") as Metodologia | "",
    branch_flow: (sistema?.branch_flow ?? "") as FlujoRamas | "",
    decision_url: sistema?.decision_url ?? "",
    status: (sistema?.status ?? "en_construccion") as EstadoSistema,
    warranty_until: sistema?.warranty_until ?? "",
    support_plan: (sistema?.support_plan ?? "ninguno") as PlanSoporte,
    origin_project_id: sistema?.origin_project_id ? String(sistema.origin_project_id) : "",
  });

  const proyectosDelCliente = projects.filter((p) => !f.client_id || p.client_id === Number(f.client_id));

  function enviar() {
    if (!f.client_id || !f.name.trim()) {
      notifyError("Faltan datos", "Cliente y nombre del sistema son obligatorios.");
      return;
    }
    onSubmit({
      client_id: Number(f.client_id),
      name: f.name.trim(),
      description: f.description.trim() || null,
      stack: f.stack.trim() || null,
      repository_url: f.repository_url.trim() || null,
      methodology: f.methodology || null,
      branch_flow: f.branch_flow || null,
      decision_url: f.decision_url.trim() || null,
      status: f.status,
      warranty_until: f.warranty_until || null,
      support_plan: f.support_plan,
      origin_project_id: f.origin_project_id ? Number(f.origin_project_id) : null,
    });
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  return (
    <div className="entity-form">
      {!sistema && !clientId && (
        <label>Cliente
          <select value={f.client_id} onChange={set("client_id")}>
            <option value="">Elige un cliente</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
        </label>
      )}
      <label>Nombre del sistema
        <input value={f.name} onChange={set("name")} maxLength={160} />
      </label>
      <label>Qué hace, en una línea que entienda el cliente
        <textarea value={f.description} onChange={set("description")} rows={2} />
      </label>
      <label className="muted-small">
        Stack de partida según el tipo de proyecto
        <select
          value=""
          onChange={(e) => {
            const stack = e.target.value;
            if (stack) setF((x) => ({ ...x, stack }));
          }}
        >
          <option value="">Elegir para rellenar…</option>
          {STACK_SUGERIDO.map((x) => <option key={x.tipo} value={x.stack}>{x.tipo}</option>)}
        </select>
      </label>
      <label className="muted-small">
        Stack elegido
        <input value={f.stack} onChange={set("stack")} placeholder="Next.js + FastAPI + PostgreSQL" maxLength={160} />
      </label>
      <div className={s.dosColumnas}>
        <label className="muted-small">
          Metodología
          <select value={f.methodology} onChange={set("methodology")}>
            <option value="">Sin elegir</option>
            {(Object.keys(METODOLOGIA) as Metodologia[]).map((k) => <option key={k} value={k}>{METODOLOGIA[k]}</option>)}
          </select>
        </label>
        <label className="muted-small">
          Flujo de ramas
          <select value={f.branch_flow} onChange={set("branch_flow")}>
            <option value="">Sin elegir</option>
            {(Object.keys(FLUJO_RAMAS) as FlujoRamas[]).map((k) => <option key={k} value={k}>{FLUJO_RAMAS[k]}</option>)}
          </select>
        </label>
      </div>
      <label className="muted-small">
        Por qué se eligió (enlace a la decisión; no lo ve el cliente)
        <input type="url" value={f.decision_url} onChange={set("decision_url")} placeholder="https://…" maxLength={500} />
      </label>
      <p className="muted-small" style={{ margin: 0 }}>
        Cuándo conviene cada opción: <Link href="/dashboard/ninja-dev">Guía Ninja Dev</Link>.
      </p>
      <label>Repositorio (no lo ve el cliente)
        <input value={f.repository_url} onChange={set("repository_url")} placeholder="https://…" maxLength={500} />
      </label>
      <div className={s.dosColumnas}>
        <label className="muted-small">
          Estado
          <select value={f.status} onChange={set("status")}>
            {(Object.keys(ESTADO_SISTEMA) as EstadoSistema[]).map((k) => (
              <option key={k} value={k}>{ESTADO_SISTEMA[k].label}</option>
            ))}
          </select>
        </label>
        <label className="muted-small">
          Plan de soporte
          <select value={f.support_plan} onChange={set("support_plan")}>
            {(Object.keys(PLAN_SOPORTE) as PlanSoporte[]).map((k) => (
              <option key={k} value={k}>{PLAN_SOPORTE[k]}</option>
            ))}
          </select>
        </label>
        <label className="muted-small">
          Garantía hasta
          <input type="date" value={f.warranty_until} onChange={set("warranty_until")} />
        </label>
        <label className="muted-small">
          Proyecto que lo construyó
          <select value={f.origin_project_id} onChange={set("origin_project_id")}>
            <option value="">Ninguno</option>
            {proyectosDelCliente.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      <p className="muted-small" style={{ margin: 0 }}>
        El carnalito ve el sistema solo si es miembro del proyecto que lo construyó.
      </p>
      <button className="button button-primary" type="button" disabled={saving} onClick={enviar}>
        {saving ? "Guardando…" : sistema ? "Guardar cambios" : "Registrar sistema"}
      </button>
    </div>
  );
}
