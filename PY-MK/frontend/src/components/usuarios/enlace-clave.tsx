"use client";

import { useState } from "react";
import { Mail, Link2 } from "lucide-react";
import { crearEnlaceClave, sendRecoveryEmail, type DashboardUser } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { recoveryEmailEnabled } from "@/lib/recovery-options";
import { Modal } from "@/components/ui/modal";

export function EnlaceClave({ user, manual = false, onClose }: {
  user: DashboardUser;
  manual?: boolean;
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(Boolean(onClose));
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  if (!user.is_active || user.role_code === "super_admin" || !user.email) return null;
  if (!manual && (!recoveryEmailEnabled || (user.role_code !== "client" && user.role_code !== "collaborator"))) return null;

  function close() {
    if (busy) return;
    setOpen(false);
    setLink("");
    onClose?.();
  }

  async function issue(viaMail: boolean) {
    setBusy(true);
    try {
      if (viaMail) {
        const { message } = await sendRecoveryEmail(user.id);
        setOpen(false);
        onClose?.();
        notifySuccess(message);
      } else {
        const { token } = await crearEnlaceClave(user.id);
        setLink(`${window.location.origin}/clave#${token}`);
      }
    } catch (e) {
      notifyError(viaMail ? "No se pudo enviar el correo" : "No se pudo generar el enlace", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      notifySuccess("Enlace copiado");
    } catch {
      notifyError("No se pudo copiar", "Selecciona el enlace y cópialo a mano.");
    }
  }

  return (
    <>
      {!onClose && <button className="button button-ghost button-sm" type="button" onClick={() => setOpen(true)}>
        Restablecer contraseña
      </button>}
      <Modal isOpen={open} title={`Recuperar acceso de ${user.full_name}`} onClose={close}>
        <div className="entity-form">
          {link ? (
            <>
              <p>Verifica su identidad y comparte el enlace en privado. Es de un solo uso y caduca en 24 horas. Reemplaza el enlace manual anterior.</p>
              <input aria-label="Enlace de contraseña" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
              <div className="panel-actions">
                <button className="button button-primary" type="button" onClick={copy}>Copiar enlace</button>
                <button className="button button-ghost" type="button" onClick={close}>Cerrar</button>
              </div>
            </>
          ) : (
            <>
              {manual && (
                <>
                  <p>Genera un enlace de un solo uso y compártelo en privado. La persona elige su nueva contraseña.</p>
                  <button className="button button-primary" type="button" disabled={busy} onClick={() => issue(false)}>
                    <Link2 size={16} aria-hidden /> Generar enlace para compartir
                  </button>
                </>
              )}
              {recoveryEmailEnabled && (
                <button className={manual ? "button button-ghost" : "button button-primary"} type="button" disabled={busy} onClick={() => issue(true)}>
                  <Mail size={16} aria-hidden /> Enviar enlace por correo
                </button>
              )}
              <button className="button button-ghost" type="button" disabled={busy} onClick={close}>Cancelar</button>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
