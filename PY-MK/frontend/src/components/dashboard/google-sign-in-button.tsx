"use client";

import { useEffect, useRef, useState } from "react";

import { getGoogleLoginConfig } from "@/lib/api";

const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

type GoogleCredentialResponse = { credential: string };

// Superficie minima de la API de Google Identity Services que usamos --
// no hay paquete de tipos oficial instalado, y no hace falta traer uno
// entero para 3 metodos.
type GoogleIdentityServices = {
  accounts: {
    id: {
      initialize: (config: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: { theme: "outline" | "filled_black"; size: "large"; width: number; text: string }
      ) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

let scriptLoadPromise: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      scriptLoadPromise = null;
      reject(new Error("Google no respondió."));
    };
    const timeout = window.setTimeout(fail, 10000);
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timeout);
      if (window.google?.accounts?.id) resolve();
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return scriptLoadPromise;
}

type GoogleSignInButtonProps = {
  onCredential: (credential: string) => void;
  busy: boolean;
};

export function GoogleSignInButton({ onCredential, busy }: GoogleSignInButtonProps) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"hidden" | "loading" | "ready" | "error">("hidden");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const target = buttonRef.current;
    if (!target) return;

    async function renderButton(container: HTMLDivElement) {
      const config = await getGoogleLoginConfig();
      if (cancelled) return;
      if (!config.enabled || !config.client_id) {
        setStatus("hidden");
        return;
      }
      setStatus("loading");
      await loadGoogleScript();
      if (cancelled || !window.google) return;
      const identity = window.google.accounts.id;
      identity.initialize({
        client_id: config.client_id,
        callback: ({ credential }) => {
          if (!cancelled) onCredential(credential);
        },
      });
      identity.renderButton(container, {
        theme: document.documentElement.dataset.theme === "light" ? "outline" : "filled_black",
        size: "large",
        width: Math.min(400, container.closest("form")?.clientWidth || 300),
        text: "continue_with",
      });
      setStatus("ready");
    }

    renderButton(target).catch(() => {
      if (!cancelled) setStatus("error");
    });
    return () => {
      cancelled = true;
      target.replaceChildren();
    };
  }, [attempt, onCredential]);

  return (
    <div className="google-signin-block" hidden={status === "hidden"}>
      {status === "error" && (
        <p role="status">
          Google no está disponible. Puedes usar tu contraseña o{" "}
          <button type="button" className="google-retry" onClick={() => setAttempt(attempt + 1)}>
            volver a intentar
          </button>.
        </p>
      )}
      {status === "loading" && <span role="status">Cargando Google…</span>}
      <div ref={buttonRef} className="google-signin-button" inert={busy} hidden={status !== "ready"} />
      {status === "ready" && <div className="google-signin-divider">o usa tu contraseña</div>}
    </div>
  );
}
