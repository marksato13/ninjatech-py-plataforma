"use client";

import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";

import { login, loginWithGoogle, type LoginResponse } from "@/lib/api";
import { persistSession } from "@/lib/auth";
import { loginSchema, type LoginFormValues } from "@/lib/validation";
import { GoogleSignInButton } from "./google-sign-in-button";

const subscribe = () => () => {};

export function LoginForm() {
  // Antes de hidratar, ningún control puede mandar credenciales con el envío nativo.
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionExpired = searchParams.get("expired") === "1";
  const [apiError, setApiError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const pending = useRef(false);
  const [googlePending, setGooglePending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const signIn = useCallback(async (authenticate: () => Promise<LoginResponse>) => {
    if (pending.current) return;
    pending.current = true;
    setApiError("");
    try {
      const response = await authenticate();
      persistSession(response.access_token, response.user);
      router.replace(response.redirect_to);
      router.refresh();
    } catch (err) {
      pending.current = false;
      setGooglePending(false);
      setApiError(err instanceof Error ? err.message : "Error al iniciar sesión");
    }
  }, [router]);

  const onCredential = useCallback((credential: string) => {
    void signIn(() => {
      setGooglePending(true);
      return loginWithGoogle(credential);
    });
  }, [signIn]);

  function onSubmit(values: LoginFormValues) {
    return signIn(() => login(values.email, values.password));
  }

  return (
    <form className="login-form" method="post" onSubmit={(event) => void handleSubmit(onSubmit)(event)} noValidate>
      <noscript>Activa JavaScript para iniciar sesión.</noscript>
      {sessionExpired && !apiError ? (
        <p className="form-error" style={{ background: "color-mix(in srgb, var(--warning) 12%, transparent)", padding: "8px 12px", borderRadius: 6 }}>
          Tu sesión expiró. Por favor, inicia sesión nuevamente.
        </p>
      ) : null}
      <GoogleSignInButton onCredential={onCredential} busy={isSubmitting || googlePending} />
      {googlePending && <p role="status">Verificando tu cuenta con Google…</p>}
      {apiError && <p role="alert" className="form-error">{apiError}</p>}
      <label>
        <span>Correo electrónico</span>
        <input
          disabled={!ready}
          type="email"
          autoComplete="email"
          placeholder="usuario@empresa.com"
          {...register("email")}
        />
        {errors.email && <p className="form-error">{errors.email.message}</p>}
      </label>

      <div>
        <label htmlFor="login-password">Contraseña</label>
        <div style={{ position: "relative" }}>
          <input
            disabled={!ready}
            id="login-password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            style={{ paddingRight: "54px" }}
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            style={{
              position: "absolute",
              right: "4px",
              width: "44px",
              height: "44px",
              display: "grid",
              placeItems: "center",
              top: "50%",
              transform: "translateY(-50%)",
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "var(--muted)",
              padding: "0",
            }}
            aria-controls="login-password"
            aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
          >
            {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
          </button>
        </div>
        {errors.password && <p className="form-error">{errors.password.message}</p>}
      </div>

      <Link href="/recuperar" style={{ color: "var(--primary)", justifySelf: "end" }}>¿Olvidaste tu contraseña?</Link>

      <button className="button button-primary" type="submit" disabled={!ready || isSubmitting || googlePending}>
        {isSubmitting ? "Ingresando..." : "Ingresar"}
      </button>

    </form>
  );
}
