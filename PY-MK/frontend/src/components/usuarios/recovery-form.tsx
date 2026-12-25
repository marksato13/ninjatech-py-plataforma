"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, KeyRound, Mail, MailCheck, ShieldCheck } from "lucide-react";
import { cerrarSesion, recoverAccess, redeemBackupCode } from "@/lib/api/auth-api";
import { recoveryEmailEnabled } from "@/lib/recovery-options";
import styles from "./recovery.module.css";

export function RecoveryForm() {
  const [byCode, setByCode] = useState(!recoveryEmailEnabled);
  const [done, setDone] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const data = new FormData(event.currentTarget);
    if (byCode && data.get("password") !== data.get("repeat")) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setBusy(true);
    try {
      if (byCode) {
        await redeemBackupCode(email.trim(), String(data.get("code")), String(data.get("password")));
        cerrarSesion();
      } else {
        await recoverAccess(email.trim());
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos completar la solicitud. Vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.stack}>
      {done ? (
        <div className={styles.notice} role="status">
          {byCode ? <ShieldCheck aria-hidden /> : <MailCheck aria-hidden />}
          <strong>{byCode ? "Contraseña guardada" : "Revisa tu correo"}</strong>
          <p>{byCode
            ? "Se cerraron las sesiones anteriores. Ingresa con tu nueva contraseña y genera nuevos códigos."
            : "Si la cuenta está activa, recibirás un enlace que dura 15 minutos. Revisa también el correo no deseado."}</p>
        </div>
      ) : (
        <>
          {recoveryEmailEnabled && <div className={styles.tabs} role="group" aria-label="Método de recuperación">
            <button type="button" disabled={busy} aria-pressed={!byCode} onClick={() => { setByCode(false); setError(""); }}>
              <Mail size={18} aria-hidden /> Correo
            </button>
            <button type="button" disabled={busy} aria-pressed={byCode} onClick={() => { setByCode(true); setError(""); }}>
              <KeyRound size={18} aria-hidden /> Código
            </button>
          </div>}
          {!recoveryEmailEnabled && (
            <p className={styles.help}>Si no guardaste un código, contacta al responsable de tu cuenta para solicitar ayuda.</p>
          )}
          <form className="login-form" onSubmit={submit}>
            <p className={styles.help}>{byCode
              ? "Usa un código de respaldo que guardaste antes de perder el acceso."
              : "Te enviaremos un enlace al correo registrado para que elijas otra contraseña."}</p>
            <label><span>Correo de tu cuenta</span>
              <input type="email" autoComplete="username" required maxLength={180} value={email}
                onChange={(event) => setEmail(event.target.value)} readOnly={busy} />
            </label>
            {byCode && (
              <>
                <label><span>Código de respaldo</span>
                  <input type="password" autoComplete="one-time-code" name="code" required minLength={20} maxLength={80} readOnly={busy} />
                </label>
                <label><span>Nueva contraseña (mínimo 8 caracteres)</span>
                  <input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={128} required readOnly={busy} />
                </label>
                <label><span>Repite la nueva contraseña</span>
                  <input type="password" name="repeat" autoComplete="new-password" minLength={8} maxLength={128} required readOnly={busy} />
                </label>
                <p className={styles.help}>Al guardar se cerrarán tus sesiones y vencerán todos los enlaces y códigos anteriores.</p>
              </>
            )}
            {error && <p role="alert" className="form-error">{error}</p>}
            <button className="button button-primary" type="submit" disabled={busy}>
              {busy ? "Procesando…" : byCode ? "Guardar contraseña" : "Enviar enlace"}
            </button>
          </form>
        </>
      )}
      {done && !byCode && (
        <button type="button" className="button button-ghost" onClick={() => { setDone(false); setByCode(true); }}>
          Usar un código de respaldo
        </button>
      )}
      <Link href="/login" className={styles.back}><ArrowLeft size={16} aria-hidden /> Volver a iniciar sesión</Link>
    </div>
  );
}
