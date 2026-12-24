"use client";

import { formatDashboardModuleLabel } from "@/lib/role-utils";

import { type KeyboardEvent, useId, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  type AccessTemplatePreview,
  applyAccessTemplate,
  getAccessTemplates,
  previewAccessTemplate,
  type CambioAccesoPersona,
  type CapacidadAcceso,
  type LineaAcceso,
  type MatrizAccesos,
  type ModuloAcceso,
  type NivelAcceso,
  type OrigenAcceso,
  type PersonaAcceso,
  getMatrizAccesos,
  updateAccesoLinea,
  updateAccesoPersona,
} from "@/lib/api/accesos";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";

const TABS = ["Por persona", "Por línea", "Quién ve qué"];
const LEVEL_LABEL: Record<NivelAcceso, string> = { none: "Sin acceso", read: "Ver", write: "Editar" };
const SOURCE_LABEL: Record<OrigenAcceso, string> = {
  role: "por rol", family: "fuera de su familia", line: "por línea", user: "ajuste personal",
};
const ROLE_LABEL: Record<string, string> = {
  super_admin: "Super admin", admin: "Admin", collaborator: "Carnalito", client: "Cliente",
};
const LINE_LEVELS = [
  { value: null, label: "Sin límite" },
  { value: "read", label: "Solo ver" },
  { value: "none", label: "Sin acceso" },
] as const;
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--primary)]";
const ROW = "grid min-w-0 gap-2 border-b border-[color:var(--line)] py-3 [overflow-wrap:anywhere]";
const INPUT = `min-h-11 w-full rounded-lg border border-[color:var(--muted)] bg-[color:var(--panel-strong)] px-3 text-[color:var(--text)] ${FOCUS}`;
const RESET = "Volver a lo de su rol y línea";
const limaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Lima" });
const todayInLima = () => limaDate.format(new Date());

type Change =
  | { kind: "person"; id: number; code: string; patch: CambioAccesoPersona }
  | { kind: "line"; id: number; code: string; limit: "read" | "none" | null };
type Editor = { pending: Change | undefined; save: (change: Change) => void };

export default function AccesosPage() {
  if (getStoredUser()?.role !== "super_admin") {
    return <section className="page-stack"><div className="state-panel">Solo el super admin puede gestionar los accesos.</div></section>;
  }
  return <AccessSettings />;
}

function AccessSettings() {
  const qc = useQueryClient();
  const queryKey = QK.accessMatrix();
  const matrix = useQuery({ queryKey, queryFn: getMatrizAccesos });
  const saving = useRef(false);
  const mutation = useMutation({
    mutationFn: async (change: Change) => {
      await qc.cancelQueries({ queryKey });
      return change.kind === "person"
        ? { kind: change.kind, row: await updateAccesoPersona(change.id, change.patch) }
        : { kind: change.kind, row: await updateAccesoLinea(change.id, { [change.code]: change.limit }) };
    },
    onSuccess: async (result) => {
      qc.setQueryData<MatrizAccesos>(queryKey, (current) => {
        if (!current) return current;
        if (result.kind === "person") {
          return { ...current, users: current.users.map((user) => user.user_id === result.row.user_id ? result.row : user) };
        }
        return { ...current, lines: current.lines.map((line) => line.id === result.row.id ? result.row : line) };
      });
      notifySuccess("Acceso guardado");
      await qc.invalidateQueries({ queryKey });
    },
    onError: (error) => notifyError("No se pudo guardar el acceso", error.message),
    onSettled: () => { saving.current = false; },
  });
  const editor: Editor = {
    pending: mutation.isPending ? mutation.variables : undefined,
    save(change) {
      if (saving.current) return;
      saving.current = true;
      mutation.mutate(change);
    },
  };

  return (
    <section className="page-stack">
      <div className="section-heading"><h2>Accesos</h2></div>
      {matrix.isPending ? <div className="state-panel" role="status">Cargando accesos…</div> : null}
      {matrix.isError ? (
        <div className="panel">
          <p className="form-error" role="alert">No se pudo cargar la matriz de accesos. {matrix.error.message}</p>
          <button type="button" className={`button button-ghost !min-h-11 ${FOCUS}`} onClick={() => void matrix.refetch()}>
            Reintentar
          </button>
        </div>
      ) : null}
      {matrix.isSuccess ? <AccessViews matrix={matrix.data} editor={editor} /> : null}
    </section>
  );
}

function AccessViews({ matrix, editor }: { matrix: MatrizAccesos; editor: Editor }) {
  const [tab, setTab] = useState(0);
  const [tabStop, setTabStop] = useState(0);
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = { ArrowLeft: (index + TABS.length - 1) % TABS.length, ArrowRight: (index + 1) % TABS.length, Home: 0, End: TABS.length - 1 };
    const target = next[event.key as keyof typeof next];
    if (target === undefined) return;
    event.preventDefault();
    setTabStop(target);
    tabs.current[target]?.focus();
  }

  return (
    <>
      <div role="tablist" aria-label="Vistas de accesos" className="flex flex-wrap gap-2">
        {TABS.map((label, index) => (
          <button key={label} ref={(node) => { tabs.current[index] = node; }} type="button" role="tab"
            id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} aria-selected={tab === index}
            tabIndex={tabStop === index ? 0 : -1}
            className={`button ${tab === index ? "button-primary font-semibold underline underline-offset-4" : "button-ghost"} !min-h-11 ${FOCUS}`}
            onClick={() => { setTab(index); setTabStop(index); }} onKeyDown={(event) => moveFocus(event, index)}>
            {label}
          </button>
        ))}
      </div>
      {TABS.map((label, index) => (
        <div key={label} id={`${id}-panel-${index}`} role="tabpanel" aria-labelledby={`${id}-tab-${index}`} hidden={tab !== index}>
          {tab === index && index === 0 ? <PeopleView matrix={matrix} editor={editor} /> : null}
          {tab === index && index === 1 ? <LinesView matrix={matrix} editor={editor} /> : null}
          {tab === index && index === 2 ? <LookupView matrix={matrix} /> : null}
        </div>
      ))}
    </>
  );
}

function PeopleView({ matrix, editor }: { matrix: MatrizAccesos; editor: Editor }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number>();
  const term = search.trim().toLocaleLowerCase("es");
  const people = matrix.users.filter((user) => `${user.full_name} ${user.email}`.toLocaleLowerCase("es").includes(term));
  const person = matrix.users.find((user) => user.user_id === selected);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <aside className="panel min-w-0" aria-label="Personas">
        <label className="grid gap-2 text-sm font-semibold">
          Buscar personas
          <input className={INPUT} type="search" name="personas" autoComplete="off" value={search}
            onChange={(event) => setSearch(event.currentTarget.value)} />
        </label>
        {people.length === 0 ? <p className="muted-small" role="status">No se encontraron personas.</p> : null}
        <ul className="m-0 mt-3 grid max-h-64 list-none gap-1 overflow-y-auto p-1 lg:max-h-[65vh]">
          {people.map((user) => (
            <li key={user.user_id} className="[content-visibility:auto] [contain-intrinsic-size:auto_64px]">
              <button type="button" aria-pressed={selected === user.user_id}
                className={`button ${selected === user.user_id ? "button-primary" : "button-ghost"} !min-h-11 w-full !justify-start text-left ${FOCUS}`}
                onClick={() => setSelected(user.user_id)}>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <strong className="block">{user.full_name}</strong>
                  <span className="block text-xs">{user.email}</span>
                  {selected === user.user_id ? <span aria-hidden="true" className="block text-xs">Seleccionada</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {person ? <PersonAccess key={person.user_id} person={person} matrix={matrix} editor={editor} />
        : <div className="state-panel">Selecciona una persona para gestionar sus accesos.</div>}
    </div>
  );
}

function PersonAccess({ person, matrix, editor }: { person: PersonaAcceso; matrix: MatrizAccesos; editor: Editor }) {
  const templateBusy = useIsMutating({ mutationKey: QK.accessMatrix() }) > 0;
  const groups = new Map<string, ModuloAcceso[]>();
  for (const entry of matrix.modules) {
    const group = groups.get(entry.group);
    if (group) group.push(entry);
    else groups.set(entry.group, [entry]);
  }
  const fixed = person.role_code === "super_admin" || person.role_code === "client";
  const fixedReason = person.role_code === "super_admin" ? "El super admin tiene acceso completo." : "El cliente usa el portal.";

  return (
    <article className="panel min-w-0 [overflow-wrap:anywhere]">
      <div className="panel-head">
        <div><h3>{person.full_name}</h3><p className="muted-small m-0"><PersonRole person={person} /></p></div>
      </div>
      {fixed ? <p className="muted-small">{fixedReason}</p> : null}
      {!fixed && person.is_active ? <TemplateEditor person={person} disabled={Boolean(editor.pending) || templateBusy} /> : null}
      {groups.size === 0 ? <p className="empty-state">No hay módulos configurados.</p> : null}
      {[...groups].map(([group, modules]) => (
        <section key={group} className="mt-4">
          <h4 className="m-0">{group}</h4>
          {modules.map((entry) => {
            const access = person.modules[entry.code];
            const allowed = entry.roles.includes(person.role_code);
            const reason = fixed ? fixedReason : allowed ? undefined : "Su rol solo permite Sin acceso en este módulo.";
            const busy = editor.pending?.kind === "person" && editor.pending.id === person.user_id && editor.pending.code === entry.code;
            const save = (level: NivelAcceso | null) => editor.save({
              kind: "person", id: person.user_id, code: entry.code, patch: { modules: { [entry.code]: level } },
            });
            return (
              <div key={entry.code} className={ROW}>
                <Segments label={formatDashboardModuleLabel(entry.code, entry.label)} value={access?.level ?? "none"} reason={reason} disabled={Boolean(editor.pending)}
                  options={matrix.levels.map((value) => ({ value, label: LEVEL_LABEL[value], disabled: fixed || (!allowed && value !== "none") }))}
                  onChange={save} />
                {access ? <div className="muted-small">Nivel efectivo: {LEVEL_LABEL[access.level]} <Source source={access.source} /></div> : null}
                {!fixed && (access?.override != null || person.module_expirations?.[entry.code]) ? (
                  <ExpirationEditor
                    key={person.module_expirations?.[entry.code] ?? ""}
                    label={formatDashboardModuleLabel(entry.code, entry.label)}
                    current={person.module_expirations?.[entry.code] ?? ""}
                    disabled={Boolean(editor.pending)}
                    onSave={(date) => editor.save({
                      kind: "person", id: person.user_id, code: entry.code,
                      patch: { module_expirations: { [entry.code]: date || null } },
                    })}
                  />
                ) : null}
                <SaveStatus busy={busy} />
                {!fixed && (access?.override != null || person.module_expirations?.[entry.code]) ? <ResetButton label={formatDashboardModuleLabel(entry.code, entry.label)} disabled={Boolean(editor.pending)} onClick={() => save(null)} /> : null}
              </div>
            );
          })}
        </section>
      ))}
      <section className="mt-5">
        <h4 className="m-0">Permisos finos</h4>
        {matrix.capabilities.length === 0 ? <p className="muted-small">No hay permisos finos configurados.</p> : null}
        {matrix.capabilities.map((capability) => (
          <CapabilitySwitch key={capability.code} capability={capability} person={person} editor={editor}
            fixed={fixed} templateBusy={templateBusy} />
        ))}
      </section>
    </article>
  );
}


function TemplateEditor({ person, disabled }: { person: PersonaAcceso; disabled: boolean }) {
  const userId = person.user_id;
  const qc = useQueryClient();
  const templates = useQuery({ queryKey: QK.accessTemplates(), queryFn: getAccessTemplates });
  const [selected, setSelected] = useState("");
  const [snapshot, setSnapshot] = useState<{ person: PersonaAcceso; preview: AccessTemplatePreview } | null>(null);
  // La vista previa deja de ser válida al guardar otro ajuste o al actualizarse la fila.
  const preview = snapshot?.person === person ? snapshot.preview : null;
  const previewRequest = useMutation({
    mutationKey: QK.accessMatrix(),
    mutationFn: () => previewAccessTemplate(userId, selected),
    onSuccess: (result) => setSnapshot({ person, preview: result }),
    onError: (error) => notifyError("No se pudo previsualizar la plantilla", error.message),
  });
  const applyRequest = useMutation({
    mutationKey: QK.accessMatrix(),
    mutationFn: (confirmation: AccessTemplatePreview) => applyAccessTemplate(userId, selected, confirmation),
    onSuccess: async () => {
      setSnapshot(null);
      await qc.invalidateQueries({ queryKey: QK.accessMatrix() });
      notifySuccess("Plantilla aplicada");
    },
    onError: (error) => {
      setSnapshot(null);
      notifyError("No se pudo aplicar la plantilla", error.message);
    },
  });
  const busy = disabled || previewRequest.isPending || applyRequest.isPending;
  const display = (value: NivelAcceso | boolean) =>
    typeof value === "boolean" ? (value ? "Concedido" : "Sin permiso") : LEVEL_LABEL[value];

  return (
    <section className="mt-4 grid gap-2" aria-label="Plantillas de acceso">
      <label className="grid gap-1">
        Plantilla de acceso
        <select aria-label="Plantilla de acceso" className={INPUT} value={selected} disabled={busy || templates.isPending}
          onChange={(event) => { setSelected(event.currentTarget.value); setSnapshot(null); }}>
          <option value="">Selecciona una plantilla</option>
          {templates.data?.map((template) => <option key={template.id} value={template.id}>{template.label}</option>)}
        </select>
      </label>
      {templates.isError ? <p role="alert">No se pudieron cargar las plantillas.</p> : null}
      <button type="button" className="button button-secondary button-sm justify-self-start"
        disabled={!selected || busy} onClick={() => { setSnapshot(null); previewRequest.mutate(); }}>
        Previsualizar plantilla
      </button>
      {preview ? (
        <div aria-label="Vista previa de plantilla" role="region">
          {preview.changes.length ? (
            <ul>
              {preview.changes.map((change) => (
                <li key={change.code}>
                  {change.label} · {display(change.before)} → {display(change.after)}
                  {change.previous_override === null ? " (nuevo ajuste personal)" : ""}
                </li>
              ))}
            </ul>
          ) : <p>La plantilla ya está aplicada.</p>}
          <button type="button" className="button button-primary button-sm"
            disabled={busy || preview.changes.length === 0} onClick={() => applyRequest.mutate(preview)}>
            Aplicar plantilla
          </button>
          <button type="button" className="button button-secondary button-sm" disabled={busy}
            onClick={() => setSnapshot(null)}>Cancelar vista previa</button>
        </div>
      ) : null}
    </section>
  );
}

function ExpirationEditor({ label, current, disabled, onSave, permission }: {
  label: string; current: string; disabled: boolean; onSave: (date: string) => void;
  permission?: boolean;
}) {
  const [date, setDate] = useState(current);
  const hint = useId();
  const min = permission ? todayInLima() : undefined;
  const past = Boolean(min && date && date < min);
  return (
    <form className="grid min-w-0 gap-2" onSubmit={(event) => {
      event.preventDefault();
      if (disabled || date === current || (permission && !date)) return;
      if (permission && date < todayInLima()) {
        notifyError("Fecha de fin inválida", "Elige hoy o un día posterior en hora de Lima.");
        return;
      }
      onSave(date);
    }}>
      <label className="muted-small grid min-w-0 gap-1">
        Fecha de fin · {label}
        <input className={`${INPUT} min-w-0`} type="date" min={min} value={date} disabled={disabled}
          aria-describedby={hint} aria-invalid={past || undefined} onChange={(event) => setDate(event.currentTarget.value)} />
      </label>
      <div id={hint} className="muted-small">
        Incluye todo el día en hora de Lima. Si quitas la fecha, el ajuste vuelve a ser indefinido.
        {past && <p className="form-error m-0" role="alert">Elige hoy o un día posterior en hora de Lima.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="button button-secondary button-sm"
          disabled={disabled || date === current || past || (permission && !date)}>Guardar fecha</button>
        {permission && current && (
          <button type="button" className="button button-ghost button-sm" disabled={disabled}
            aria-label={`Quitar fecha · ${label}`} onClick={() => onSave("")}>Quitar fecha</button>
        )}
      </div>
    </form>
  );
}

function CapabilitySwitch({ capability, person, editor, fixed, templateBusy }: {
  capability: CapacidadAcceso; person: PersonaAcceso; editor: Editor; fixed: boolean; templateBusy: boolean;
}) {
  const id = useId();
  const access = person.capabilities[capability.code];
  const moduleLevel = person.modules[capability.module]?.level ?? "none";
  const granted = Boolean(access?.granted && moduleLevel !== "none");
  const blocked = moduleLevel === "none";
  const assignable = capability.roles.includes(person.role_code);
  const resetDisabled = fixed || !assignable || !person.is_active || !access || templateBusy || Boolean(editor.pending);
  const disabled = resetDisabled || blocked;
  const expiration = person.permission_expirations?.[capability.code] ?? "";
  const busy = editor.pending?.kind === "person" && editor.pending.id === person.user_id && editor.pending.code === capability.code;
  const save = (value: boolean | null) => editor.save({
    kind: "person", id: person.user_id, code: capability.code, patch: { capabilities: { [capability.code]: value } },
  });

  return (
    <div className={ROW}>
      <label className="relative flex min-h-11 w-fit cursor-pointer items-center gap-3">
        <input type="checkbox" role="switch" className="peer sr-only" checked={granted}
          aria-describedby={id} disabled={disabled}
          onChange={(event) => save(event.currentTarget.checked)} />
        <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[color:var(--muted)] bg-[color:var(--panel-strong)] before:absolute before:left-1 before:top-[3px] before:size-4 before:rounded-full before:bg-[color:var(--muted)] peer-checked:before:translate-x-5 peer-checked:before:bg-[color:var(--primary)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[color:var(--primary)] peer-disabled:opacity-60" />
        <strong>{capability.label}</strong>
      </label>
      <div id={id} className="muted-small">
        <p className="m-0">{capability.description}</p>
        <p className="mb-0 mt-1">{granted ? "Concedido" : "Sin permiso"} {access ? <Source source={access.source} /> : null}</p>
        {!fixed && !assignable ? <p className="mb-0 mt-1">Su rol no admite este permiso.</p>
          : blocked ? <p className="mb-0 mt-1">Requiere al menos el nivel Ver en su módulo.</p> : null}
      </div>
      <SaveStatus busy={busy} />
      {!fixed && access?.override != null && (
        <>
          <ExpirationEditor key={`${access.override}-${expiration}`} label={capability.label} current={expiration}
            disabled={disabled} permission
            onSave={(date) => editor.save({
              kind: "person", id: person.user_id, code: capability.code,
              patch: { permission_expirations: { [capability.code]: date || null } },
            })} />
          <ResetButton label={capability.label} disabled={resetDisabled} onClick={() => save(null)} />
        </>
      )}
    </div>
  );
}

function LinesView({ matrix, editor }: { matrix: MatrizAccesos; editor: Editor }) {
  if (matrix.lines.length === 0) return <div className="state-panel">No hay líneas configuradas.</div>;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {matrix.lines.map((line) => <LineCard key={line.id} line={line} modules={matrix.modules} editor={editor} />)}
    </div>
  );
}

function LineCard({ line, modules, editor }: { line: LineaAcceso; modules: ModuloAcceso[]; editor: Editor }) {
  const available = modules.filter((entry) => !line.family || !entry.family || entry.family === line.family || line.policies[entry.code] != null);
  return (
    <article className="panel min-w-0">
      <div className="panel-head"><h3 className="[overflow-wrap:anywhere]">{line.name}</h3></div>
      {available.length === 0 ? <p className="muted-small">No hay módulos para esta línea.</p> : null}
      {available.map((entry) => {
        const policy = line.policies[entry.code];
        const value = policy === "read" || policy === "none" ? policy : null;
        const busy = editor.pending?.kind === "line" && editor.pending.id === line.id && editor.pending.code === entry.code;
        return (
          <div key={entry.code} className={ROW}>
            <Segments label={formatDashboardModuleLabel(entry.code, entry.label)} options={LINE_LEVELS} value={value} disabled={Boolean(editor.pending)}
              onChange={(limit) => editor.save({ kind: "line", id: line.id, code: entry.code, limit })} />
            <p className="muted-small m-0">Límite actual: {LINE_LEVELS.find((option) => option.value === value)?.label}</p>
            <SaveStatus busy={busy} />
          </div>
        );
      })}
    </article>
  );
}

function LookupView({ matrix }: { matrix: MatrizAccesos }) {
  const [selection, setSelection] = useState("");
  const entry = matrix.modules.find((item) => `module:${item.code}` === selection);
  const capability = matrix.capabilities.find((item) => `capability:${item.code}` === selection);
  const rows = entry || capability ? matrix.users.map((person) => {
    if (capability) {
      const access = person.capabilities[capability.code];
      const parent = person.modules[capability.module];
      const available = parent?.level === "read" || parent?.level === "write";
      return { person, label: available && access?.granted ? "Concedido" : "Sin permiso",
        reason: available ? (access ? SOURCE_LABEL[access.source] : "sin datos en la matriz")
          : `módulo sin acceso${parent ? ` (${SOURCE_LABEL[parent.source]})` : ""}` };
    }
    const access = entry ? person.modules[entry.code] : undefined;
    return { person, label: access ? LEVEL_LABEL[access.level] : "Sin datos",
      reason: access ? SOURCE_LABEL[access.source] : "sin datos en la matriz" };
  }) : [];

  return (
    <article className="panel">
      <label className="grid max-w-lg gap-2 text-sm font-semibold">
        Módulo o permiso fino
        <select className={INPUT} name="acceso" value={selection} onChange={(event) => setSelection(event.currentTarget.value)}>
          <option value="">Elige un módulo o permiso fino</option>
          <optgroup label="Módulos">
            {matrix.modules.map((item) => <option key={item.code} value={`module:${item.code}`}>{formatDashboardModuleLabel(item.code, item.label)}</option>)}
          </optgroup>
          <optgroup label="Permisos finos">
            {matrix.capabilities.map((item) => <option key={item.code} value={`capability:${item.code}`}>{item.label}</option>)}
          </optgroup>
        </select>
      </label>
      {selection && rows.length === 0 ? <p className="empty-state">No hay personas en la matriz para esta consulta.</p> : null}
      {rows.length > 0 ? (
        <ul className="m-0 mt-3 list-none p-0" aria-label={`Personas y acceso a ${capability?.label ?? (entry && formatDashboardModuleLabel(entry.code, entry.label))}`}>
          {rows.map(({ person, label, reason }) => (
            <li key={person.user_id} className={`${ROW} [content-visibility:auto] [contain-intrinsic-size:auto_72px] sm:grid-cols-2`}>
              <div><strong>{person.full_name}</strong><div className="muted-small"><PersonRole person={person} /></div></div>
              <div><strong>{label}</strong><div className="muted-small">{reason}</div></div>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

function Segments<T extends string | null>({ label, value, options, reason, disabled, onChange }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  reason?: string;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" aria-describedby={reason ? `${id}-reason` : undefined}>
      <legend className="p-0 font-semibold">{label}</legend>
      <div className="mt-2 flex w-fit max-w-full flex-wrap gap-1 rounded-lg border border-[color:var(--line)] p-1">
        {options.map((option) => (
          <label key={option.label} className="relative">
            <input type="radio" name={id} value={option.value ?? ""} className="peer sr-only" checked={value === option.value}
              disabled={option.disabled} aria-disabled={disabled || undefined}
              aria-describedby={option.disabled && reason ? `${id}-reason` : undefined}
              onChange={() => { if (!disabled) onChange(option.value); }} />
            <span className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-md px-2 text-center text-sm hover:bg-[color:var(--row-hover)] peer-checked:bg-[color:var(--primary-soft)] peer-checked:font-semibold peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-[color:var(--primary)] peer-disabled:cursor-not-allowed peer-disabled:opacity-60">
              <span aria-hidden="true">{value === option.value ? "✓" : ""}</span>{option.label}
            </span>
          </label>
        ))}
      </div>
      {reason ? <p id={`${id}-reason`} className="muted-small mb-0 mt-2">{reason}</p> : null}
    </fieldset>
  );
}

function Source({ source }: { source: OrigenAcceso }) {
  return <span className="inline-block rounded-full border border-[color:var(--line)] px-2">{SOURCE_LABEL[source]}</span>;
}

function PersonRole({ person }: { person: PersonaAcceso }) {
  return <>{ROLE_LABEL[person.role_code] ?? person.role_code}{person.is_active ? "" : " · Cuenta desactivada"}</>;
}

function ResetButton({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-disabled={disabled || undefined} aria-label={`${RESET} · ${label}`}
      className={`button button-ghost !min-h-11 w-fit !whitespace-normal text-left ${FOCUS}`}
      onClick={() => { if (!disabled) onClick(); }}>
      {RESET}
    </button>
  );
}

function SaveStatus({ busy }: { busy: boolean }) {
  return <div className={busy ? "muted-small" : "sr-only"} role="status">{busy ? "Guardando…" : null}</div>;
}
