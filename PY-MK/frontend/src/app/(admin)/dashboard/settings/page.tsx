"use client";

import { Pencil, Plus, Power } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

import {
  AreaItem,
  DocTypeItem,
  ProjectTypeItem,
  createArea,
  createDocType,
  createProjectType,
  getAreaUsage,
  getAreas,
  getDocTypes,
  getProjectTypeUsage,
  getProjectTypes,
  updateArea,
  updateProjectType,
} from "@/lib/api";
import { getProductUsage, updateProduct } from "@/lib/api/projects";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { getDocScopeLabel } from "@/lib/role-utils";
import { QK } from "@/lib/query-keys";
import { AlertThresholdSettings } from "./alert-threshold-settings";
import { ProductSettings } from "./product-settings";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

type CatalogTab = "project-types" | "areas";
type ToggleTab = CatalogTab | "products";
type Tab = ToggleTab | "doc-types" | "thresholds";

const docTypeSchema = z.object({
  name:  z.string().min(2, "Mínimo 2 caracteres").max(100),
  scope: z.enum(["public", "private", "both"]),
});
type DocTypeFormValues = z.infer<typeof docTypeSchema>;

const catalogSchema = z.object({
  name: z.string().min(2, "Mínimo 2 caracteres").max(120),
});
type CatalogFormValues = z.infer<typeof catalogSchema>;

// areas y tipos de proyecto comparten forma (id, name, slug, is_active) y
// el cambio de estado también se comparte con productos.
const CATALOG_API = {
  "areas": { update: updateArea, usage: getAreaUsage },
  "project-types": { update: updateProjectType, usage: getProjectTypeUsage },
  products: { update: updateProduct, usage: getProductUsage },
} as const;

const FILA = "!grid-cols-[minmax(0,1fr)_100px_110px] max-[640px]:!grid-cols-[minmax(0,1fr)]";
const FILA_AREA = "!grid-cols-[minmax(0,1fr)_200px_100px_110px] max-[900px]:!grid-cols-[minmax(0,1fr)]";

const TAB_KEY: Record<ToggleTab, readonly unknown[]> = {
  "project-types": QK.projectTypes(),
  areas: QK.areas(),
  products: QK.productsManagement(),
};

export default function DashboardSettingsPage() {
  const user         = getStoredUser();
  const isSuperAdmin = user?.role === "super_admin";
  const isAdmin      = user?.role === "admin" || isSuperAdmin;
  const queryClient  = useQueryClient();

  const [tab,        setTab]        = useState<Tab>("project-types");
  const [showCreate, setShowCreate] = useState(false);
  const [editingId,  setEditingId]  = useState<number | null>(null);
  const [checkingProductUsage, setCheckingProductUsage] = useState(false);
  // Línea de negocio de un área nueva (plan 34). Vacía = de las dos líneas.
  const [nuevaLinea, setNuevaLinea] = useState<"" | "sec" | "dev">("");

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<DocTypeFormValues>({
    resolver: zodResolver(docTypeSchema),
    defaultValues: { name: "", scope: "public" },
  });

  const catalogForm = useForm<CatalogFormValues>({
    resolver: zodResolver(catalogSchema),
    defaultValues: { name: "" },
  });
  const editForm = useForm<CatalogFormValues>({
    resolver: zodResolver(catalogSchema),
    defaultValues: { name: "" },
  });

  const { data: projectTypes = [], isLoading: ptLoading, error: ptError } = useQuery<ProjectTypeItem[]>({
    queryKey: QK.projectTypes(),
    queryFn:  () => getProjectTypes(),
  });

  const { data: areas = [], isLoading: arLoading, error: arError } = useQuery<AreaItem[]>({
    queryKey: QK.areas(),
    queryFn:  () => getAreas(),
  });

  const { data: docTypes = [], isLoading: dtLoading, error: dtError } = useQuery<DocTypeItem[]>({
    queryKey: QK.docTypes(),
    queryFn:  () => getDocTypes(),
  });

  const createDocTypeMutation = useMutation({
    mutationFn: (v: DocTypeFormValues) => createDocType({ name: v.name, scope: v.scope }),
    onSuccess: () => {
      notifySuccess("Tipo de documento creado");
      reset();
      setShowCreate(false);
      queryClient.invalidateQueries({ queryKey: QK.docTypes() });
    },
    onError: (err) => notifyError("Error", err instanceof Error ? err.message : undefined),
  });

  const createCatalogMutation = useMutation({
    mutationFn: (v: CatalogFormValues & { catalogTab: CatalogTab }) =>
      v.catalogTab === "areas"
        ? createArea({ name: v.name, business_line: nuevaLinea || null })
        : createProjectType({ name: v.name }),
    onSuccess: (_data, { catalogTab }) => {
      notifySuccess(catalogTab === "areas" ? "Área creada" : "Tipo de proyecto creado");
      catalogForm.reset();
      setNuevaLinea("");
      setShowCreate(false);
      queryClient.invalidateQueries({ queryKey: TAB_KEY[catalogTab] });
    },
    onError: (err) => notifyError("Error", err instanceof Error ? err.message : undefined),
  });

  const renameCatalogMutation = useMutation({
    mutationFn: ({ catalogTab, id, name }: { catalogTab: CatalogTab; id: number; name: string }) =>
      CATALOG_API[catalogTab].update(id, { name }),
    onSuccess: (_data, { catalogTab }) => {
      notifySuccess("Nombre actualizado");
      setEditingId(null);
      editForm.reset();
      queryClient.invalidateQueries({ queryKey: TAB_KEY[catalogTab] });
    },
    onError: (err) => notifyError("Error", err instanceof Error ? err.message : undefined),
  });

  const lineaMutation = useMutation({
    mutationFn: ({ id, linea }: { id: number; linea: "" | "sec" | "dev" }) =>
      updateArea(id, { business_line: linea || null }),
    onSuccess: (_data, { linea }) => {
      notifySuccess(linea ? `Área asignada a ${linea === "sec" ? "Ninja Sec" : "Ninja Dev"}` : "Área de las dos líneas");
      queryClient.invalidateQueries({ queryKey: QK.areas() });
    },
    onError: (err) => notifyError("No se pudo cambiar la línea", err instanceof Error ? err.message : undefined),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ catalogTab, id, isActive, confirmDeactivation }: { catalogTab: ToggleTab; id: number; isActive: boolean; confirmDeactivation?: boolean }) =>
      CATALOG_API[catalogTab].update(id, { is_active: isActive, confirm_deactivation: confirmDeactivation ?? false }),
    onSuccess: (_data, variables) => {
      notifySuccess(variables.isActive ? "Registro activado" : "Registro desactivado");
      if (variables.catalogTab === "products") {
        return Promise.all([
          queryClient.invalidateQueries({ queryKey: QK.products() }),
          queryClient.invalidateQueries({ queryKey: QK.projectsPage() }),
        ]).then(() => undefined);
      }
      return queryClient.invalidateQueries({ queryKey: TAB_KEY[variables.catalogTab] });
    },
    onError: (err, { catalogTab, isActive }) => {
      if (catalogTab === "products" && !isActive && "status" in err && err.status === 409) {
        notifyError("Cambió el uso del producto", "Vuelve a desactivarlo para revisar los proyectos que lo usan.");
        return;
      }
      notifyError("Error", err.message);
    },
  });

  async function handleDeactivate(catalogTab: ToggleTab, id: number, name: string) {
    // Si no se sabe cuántos registros lo usan, no se puede afirmar que no está en uso.
    let inUseBy: number;
    try {
      ({ in_use_by: inUseBy } = await CATALOG_API[catalogTab].usage(id));
    } catch (err) {
      notifyError("No se pudo comprobar si está en uso", err instanceof Error ? err.message : undefined);
      return;
    }
    const confirmed = await confirmDelete({
      title: `¿Desactivar "${name}"?`,
      text: inUseBy > 0
        ? `${inUseBy} registro(s) lo usan actualmente. El histórico sigue siendo válido, pero dejará de estar disponible para elegir en registros nuevos.`
        : "No está en uso. Dejará de estar disponible para elegir en registros nuevos.",
      confirmText: "Sí, desactivar",
    });
    if (!confirmed) return;
    toggleActiveMutation.mutate({ catalogTab, id, isActive: false, confirmDeactivation: inUseBy > 0 });
  }

  async function handleProductToggle(id: number, name: string, isActive: boolean) {
    if (!isActive) {
      toggleActiveMutation.mutate({ catalogTab: "products", id, isActive: true });
      return;
    }
    setCheckingProductUsage(true);
    try {
      await handleDeactivate("products", id, name);
    } finally {
      setCheckingProductUsage(false);
    }
  }

  const TAB_LABELS: Record<Tab, string> = {
    "project-types": "Tipos de proyecto",
    "areas":         "Áreas",
    "products":      "Productos",
    "doc-types":     "Tipos de documento",
    thresholds:      "Umbrales de alerta",
  };

  const isLoading = { "project-types": ptLoading, areas: arLoading, products: false, "doc-types": dtLoading, thresholds: false }[tab];
  const error = { "project-types": ptError, areas: arError, products: null, "doc-types": dtError, thresholds: null }[tab];

  if (!isAdmin) {
    return (
      <section className="page-stack">
        <ErrorState>No tienes permisos para acceder a esta sección.</ErrorState>
      </section>
    );
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Configuración</h2>
        </div>
        {isSuperAdmin && <span className="badge badge-active">Super Admin</span>}
      </div>

      <div className="tab-list">
        {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            className={`tab ${tab === t ? "tab-active" : ""}`}
            type="button"
            onClick={() => { setTab(t); setShowCreate(false); setEditingId(null); reset(); catalogForm.reset(); }}
          >
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      <article className="panel">
        {tab !== "products" && <div className="panel-head">
          <div>
            {tab !== "thresholds" && <p className="eyebrow">Catálogo</p>}
            <h3>{TAB_LABELS[tab]}</h3>
          </div>
          {tab !== "thresholds" && (
            <button
              className="button button-primary button-sm"
              type="button"
              onClick={() => { setShowCreate((s) => !s); setEditingId(null); }}
            >
              <Plus size={14} /> Nuevo
            </button>
          )}
        </div>}

        {showCreate && (tab === "areas" || tab === "project-types") && (
          <form
            className="entity-form"
            onSubmit={catalogForm.handleSubmit((v) => createCatalogMutation.mutate({ ...v, catalogTab: tab }))}
            style={{ borderTop: "1px solid var(--line)", paddingTop: 14, marginBottom: 14 }}
          >
            <div className={`grid items-start gap-2.5 max-[640px]:grid-cols-1 ${tab === "areas" ? "grid-cols-[minmax(0,1fr)_200px_auto]" : "grid-cols-[minmax(0,1fr)_auto]"}`}>
              <div>
                <input
                  type="text"
                  aria-label={tab === "areas" ? "Nombre del área" : "Nombre del tipo de proyecto"}
                  placeholder={tab === "areas" ? "Nombre del área" : "Nombre del tipo de proyecto"}
                  {...catalogForm.register("name")}
                />
                {catalogForm.formState.errors.name && (
                  <p className="form-error">{catalogForm.formState.errors.name.message}</p>
                )}
              </div>
              {tab === "areas" ? (
                <SelectorLinea value={nuevaLinea} onChange={setNuevaLinea} />
              ) : null}
              <button
                className="button button-success button-sm"
                type="submit"
                disabled={createCatalogMutation.isPending}
              >
                Guardar
              </button>
            </div>
          </form>
        )}

        {showCreate && tab === "doc-types" && (
          <form
            className="entity-form"
            onSubmit={handleSubmit((v) => createDocTypeMutation.mutate(v))}
            style={{ borderTop: "1px solid var(--line)", paddingTop: 14, marginBottom: 14 }}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-2.5 max-[640px]:grid-cols-1">
              <div>
                <input type="text" aria-label="Nombre del tipo de documento" placeholder="Nombre del tipo de documento" {...register("name")} />
                {errors.name && <p className="form-error">{errors.name.message}</p>}
              </div>
              <select aria-label="Alcance" {...register("scope")} style={{ height: 42 }}>
                <option value="public">Público</option>
                <option value="private">Privado</option>
                <option value="both">Ambos</option>
              </select>
              <button className="button button-success button-sm" type="submit" disabled={isSubmitting}>
                Guardar
              </button>
            </div>
          </form>
        )}

        {tab === "products" ? (
          <ProductSettings
            key={user.id}
            role={user.role}
            toggling={checkingProductUsage || toggleActiveMutation.isPending}
            onToggle={handleProductToggle}
          />
        ) : tab === "thresholds" ? (
          <AlertThresholdSettings key={user.id} userId={user.id} />
        ) : isLoading ? (
          <LoadingState>Cargando…</LoadingState>
        ) : error ? (
          <p className="form-error" role="alert">No se pudo cargar el catálogo: {error.message}</p>
        ) : (
          <div className="table-like">
            {tab === "project-types" && (
              <>
                <div className={`table-row table-head max-[640px]:!hidden ${FILA}`}>
                  <span>Nombre</span><span>Estado</span><span>Acciones</span>
                </div>
                {projectTypes.map((item) => (
                  <CatalogRow
                    key={item.id}
                    item={item}
                    catalogTab="project-types"
                    isAdmin={isAdmin}
                    editingId={editingId}
                    setEditingId={setEditingId}
                    editForm={editForm}
                    onRename={(id, name) => renameCatalogMutation.mutate({ catalogTab: "project-types", id, name })}
                    onToggleActive={(id) =>
                      item.is_active
                        ? handleDeactivate("project-types", id, item.name)
                        : toggleActiveMutation.mutate({ catalogTab: "project-types", id, isActive: true })
                    }
                  />
                ))}
                {projectTypes.length === 0 && <div className="empty-state">Sin registros.</div>}
              </>
            )}

            {tab === "areas" && (
              <>
                <p className="muted-small" style={{ margin: "0 0 10px" }}>
                  La línea de negocio decide en qué modo del panel (Ninja Sec o Ninja Dev) aparecen los proyectos y
                  servicios del área. Un área de las dos líneas aparece en ambos.
                </p>
                <div className={`table-row table-head max-[900px]:!hidden ${FILA_AREA}`}>
                  <span>Área</span><span>Línea de negocio</span><span>Estado</span><span>Acciones</span>
                </div>
                {areas.map((item) => (
                  <CatalogRow
                    key={item.id}
                    item={item}
                    catalogTab="areas"
                    isAdmin={isAdmin}
                    editingId={editingId}
                    setEditingId={setEditingId}
                    editForm={editForm}
                    onRename={(id, name) => renameCatalogMutation.mutate({ catalogTab: "areas", id, name })}
                    onToggleActive={(id) =>
                      item.is_active
                        ? handleDeactivate("areas", id, item.name)
                        : toggleActiveMutation.mutate({ catalogTab: "areas", id, isActive: true })
                    }
                    extra={
                      <SelectorLinea
                        value={(item as AreaItem).business_line ?? ""}
                        disabled={!isAdmin || lineaMutation.isPending}
                        onChange={(linea) => lineaMutation.mutate({ id: item.id, linea })}
                      />
                    }
                  />
                ))}
                {areas.length === 0 && <div className="empty-state">Sin registros.</div>}
              </>
            )}

            {tab === "doc-types" && (
              <>
                <div className={`table-row table-head max-[640px]:!hidden ${FILA}`}>
                  <span>Nombre</span><span>Alcance</span><span>Estado</span>
                </div>
                {docTypes.map((item) => (
                  <div className={`table-row ${FILA}`} key={item.id}>
                    <span>{item.name}</span>
                    <span className="muted-small">{getDocScopeLabel(item.scope)}</span>
                    <span className={`badge justify-self-start ${item.is_active ? "badge-active" : "badge-archived"}`}>
                      {item.is_active ? "Activo" : "Inactivo"}
                    </span>
                  </div>
                ))}
                {docTypes.length === 0 && <div className="empty-state">Sin registros.</div>}
              </>
            )}
          </div>
        )}
      </article>

      <article className="panel">
        <div className="panel-head !mb-0 !items-center">
          <h3>Procedimientos</h3>
          <Link className="button button-primary !min-h-11" href="/dashboard/settings/procedimientos">Ver procedimientos</Link>
        </div>
      </article>

      {isSuperAdmin && (
        <article className="panel">
          <div className="panel-head flex-wrap gap-2">
            <div><p className="eyebrow">Accesos</p><h3>Líneas y accesos</h3></div>
            <div className="flex flex-wrap gap-2">
              <Link className="button button-primary !min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" href="/dashboard/settings/lineas">Gestionar líneas</Link>
              <Link className="button button-ghost !min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" href="/dashboard/settings/accesos">Gestionar accesos con niveles</Link>
            </div>
          </div>
          <p style={{ color: "var(--muted)", margin: 0, fontSize: "0.88rem" }}>
            Crea líneas de negocio y decide en cuáles trabaja cada admin y carnalito.
          </p>
        </article>
      )}

      {isSuperAdmin && (
        <article className="panel">
          <div className="panel-head">
            <div><p className="eyebrow">Navegación</p><h3>Menús por rol</h3></div>
            <Link className="button button-primary button-sm" href="/dashboard/settings/menus">Editar menús</Link>
          </div>
          <p style={{ color: "var(--muted)", margin: 0, fontSize: "0.88rem" }}>
            Decide qué opciones ve cada rol en el sitio web, en el panel del equipo y en el portal.
          </p>
        </article>
      )}
    </section>
  );
}

function CatalogRow({
  item,
  isAdmin,
  editingId,
  setEditingId,
  editForm,
  onRename,
  onToggleActive,
  extra,
}: {
  item: AreaItem | ProjectTypeItem;
  catalogTab: CatalogTab;
  isAdmin: boolean;
  editingId: number | null;
  setEditingId: (id: number | null) => void;
  editForm: ReturnType<typeof useForm<CatalogFormValues>>;
  onRename: (id: number, name: string) => void;
  onToggleActive: (id: number) => void;
  /** Columna adicional entre el nombre y el estado (la línea de negocio de las áreas). */
  extra?: ReactNode;
}) {
  const isEditing = editingId === item.id;
  const columnas = extra ? FILA_AREA : FILA;

  if (isEditing) {
    return (
      <form
        className={`table-row items-center ${columnas}`}
        onSubmit={editForm.handleSubmit((v) => onRename(item.id, v.name))}
      >
        <div>
          <input type="text" aria-label="Nombre" autoFocus {...editForm.register("name")} />
          {editForm.formState.errors.name && (
            <p className="form-error">{editForm.formState.errors.name.message}</p>
          )}
        </div>
        {extra}
        <span className={`badge justify-self-start ${item.is_active ? "badge-active" : "badge-archived"}`}>
          {item.is_active ? "Activo" : "Inactivo"}
        </span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <button className="button button-success button-sm" type="submit">Guardar</button>
          <button
            className="button button-ghost button-sm"
            type="button"
            onClick={() => setEditingId(null)}
          >
            Cancelar
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className={`table-row items-center ${columnas}`}>
      <span className="[overflow-wrap:anywhere]">{item.name}</span>
      {extra}
      <span className={`badge justify-self-start ${item.is_active ? "badge-active" : "badge-archived"}`}>
        {item.is_active ? "Activo" : "Inactivo"}
      </span>
      {isAdmin ? (
        <div style={{ display: "flex", gap: 6 }}>
          <button
            className="button button-ghost button-sm"
            type="button"
            title="Editar nombre"
            aria-label={`Editar nombre de ${item.name}`}
            onClick={() => { setEditingId(item.id); editForm.reset({ name: item.name }); }}
          >
            <Pencil size={14} />
          </button>
          <button
            className={`button button-sm ${item.is_active ? "button-ghost" : "button-success"}`}
            type="button"
            title={item.is_active ? "Desactivar" : "Activar"}
            aria-label={`${item.is_active ? "Desactivar" : "Activar"} ${item.name}`}
            onClick={() => onToggleActive(item.id)}
          >
            <Power size={14} />
          </button>
        </div>
      ) : (
        <span />
      )}
    </div>
  );
}

function SelectorLinea({
  value,
  onChange,
  disabled = false,
}: {
  value: "" | "sec" | "dev";
  onChange: (linea: "" | "sec" | "dev") => void;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label="Línea de negocio"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as "" | "sec" | "dev")}
    >
      <option value="">Ambas líneas</option>
      <option value="sec">Ninja Sec</option>
      <option value="dev">Ninja Dev</option>
    </select>
  );
}
