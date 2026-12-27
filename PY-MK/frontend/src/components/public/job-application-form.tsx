"use client";

import { FormEvent, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8021/api/v1";

type Campo = "full_name" | "email" | "desired_role" | "skills_summary";
type Errores = Partial<Record<Campo, string>>;

// Lo que pide el servidor (JobApplicationCreate), dicho para quien no conoce la plataforma.
const MENSAJE: Record<Campo, string> = {
  full_name: "Escribe tu nombre completo, con al menos 2 letras.",
  email: "Escribe un correo válido, por ejemplo nombre@correo.com.",
  desired_role: "Escribe el rol o cargo que te interesa.",
  skills_summary: "Cuéntanos tus habilidades y experiencia en al menos 5 caracteres.",
};

export function validarPostulacion(datos: Record<Campo, string>): Errores {
  const errores: Errores = {};
  if (datos.full_name.trim().length < 2) errores.full_name = MENSAJE.full_name;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email.trim())) errores.email = MENSAJE.email;
  if (!datos.desired_role.trim()) errores.desired_role = MENSAJE.desired_role;
  if (datos.skills_summary.trim().length < 5) errores.skills_summary = MENSAJE.skills_summary;
  return errores;
}

/** Errores de validación del servidor (422) por campo. Los demás se dicen en general. */
function erroresDelServidor(cuerpo: unknown): Errores {
  const detalle = (cuerpo as { detail?: unknown })?.detail;
  if (!Array.isArray(detalle)) return {};
  const errores: Errores = {};
  for (const item of detalle) {
    const campo = Array.isArray(item?.loc) ? item.loc.at(-1) : null;
    if (campo in MENSAJE) errores[campo as Campo] = MENSAJE[campo as Campo];
  }
  return errores;
}

type Estado = { tipo: "ok" | "error"; texto: string } | null;
const VACIO: Record<Campo, string> = { full_name: "", email: "", desired_role: "", skills_summary: "" };

/**
 * Valida y envía la postulación. Envía lo escrito tal cual, con los mismos campos de siempre.
 * Devuelve los errores de cada campo y el aviso general.
 */
export async function enviarPostulacion(datos: Record<Campo, string>, enviar: typeof fetch = fetch): Promise<{ errores: Errores; estado: Estado }> {
  const locales = validarPostulacion(datos);
  if (Object.keys(locales).length) return { errores: locales, estado: null };
  try {
    const response = await enviar(`${API_URL}/job-applications/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(datos),
    });
    if (response.ok) return { errores: {}, estado: { tipo: "ok", texto: "Postulación enviada correctamente." } };
    const delServidor = response.status === 422 ? erroresDelServidor(await response.json().catch(() => null)) : {};
    return {
      errores: delServidor,
      estado: { tipo: "error", texto: Object.keys(delServidor).length ? "Revisa los campos marcados." : "No se pudo enviar la postulación. Inténtalo de nuevo en unos minutos." },
    };
  } catch {
    return { errores: {}, estado: { tipo: "error", texto: "No se pudo enviar la postulación. Revisa tu conexión e inténtalo de nuevo." } };
  }
}

export function JobApplicationForm() {
  const [datos, setDatos] = useState<Record<Campo, string>>(VACIO);
  const [errores, setErrores] = useState<Errores>({});
  const [enviando, setEnviando] = useState(false);
  const [estado, setEstado] = useState<Estado>(null);
  const poner = (campo: Campo) => (event: { target: { value: string } }) => {
    setDatos((actual) => ({ ...actual, [campo]: event.target.value }));
    setErrores((actual) => ({ ...actual, [campo]: undefined }));
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (enviando) return;
    setEstado(null);
    setEnviando(true);
    try {
      const resultado = await enviarPostulacion(datos);
      setErrores(resultado.errores);
      setEstado(resultado.estado);
      if (resultado.estado?.tipo === "ok") setDatos(VACIO);
    } finally {
      setEnviando(false);
    }
  }

  const campo = (id: Campo, etiqueta: string, control: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => React.ReactNode) => (
    <div className="form-field">
      <label className="form-field">
        {etiqueta}
        {control({ id: `postulacion-${id}`, "aria-invalid": Boolean(errores[id]), "aria-describedby": errores[id] ? `postulacion-${id}-error` : undefined })}
      </label>
      {errores[id] ? <p id={`postulacion-${id}-error`} className="form-error">{errores[id]}</p> : null}
    </div>
  );

  return (
    <form className="public-form" onSubmit={handleSubmit} noValidate>
      <h3>Quiero formar parte de Ninja Tech</h3>
      {campo("full_name", "Nombre completo", (p) => <input {...p} autoComplete="name" maxLength={150} value={datos.full_name} onChange={poner("full_name")} />)}
      {campo("email", "Correo", (p) => <input {...p} type="email" autoComplete="email" value={datos.email} onChange={poner("email")} />)}
      {campo("desired_role", "Rol o cargo que te interesa", (p) => <input {...p} maxLength={100} value={datos.desired_role} onChange={poner("desired_role")} />)}
      {campo("skills_summary", "Resumen de habilidades y experiencia", (p) => <textarea {...p} rows={5} maxLength={1000} value={datos.skills_summary} onChange={poner("skills_summary")} />)}
      {estado ? <p className={estado.tipo === "ok" ? "form-status" : "form-error"} role={estado.tipo === "ok" ? "status" : "alert"}>{estado.texto}</p> : null}
      <button className="button button-primary" type="submit" disabled={enviando}>{enviando ? "Enviando…" : "Enviar postulación"}</button>
    </form>
  );
}
