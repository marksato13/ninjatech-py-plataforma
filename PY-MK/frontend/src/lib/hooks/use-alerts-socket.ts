"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { AlertItem } from "@/lib/api";
import { API_BASE } from "@/lib/api/client";
import { hasSession, isSessionExpired } from "@/lib/auth";
import { QK } from "@/lib/query-keys";

const INITIAL_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const INITIAL_SNAPSHOT_TIMEOUT_MS = 10_000;
// El servidor no aceptó la sesión: reintentar con la misma no sirve.
const CLOSE_UNAUTHORIZED = 4401;

function buildWsUrl(): string {
  let base: string;
  if (API_BASE.startsWith("http")) {
    base = API_BASE.replace(/^http/, "ws");
  } else {
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    base = `${protocol}://${window.location.host}${API_BASE}`;
  }

  return `${base}/alerts/ws`;
}

export function useAlertsSocket() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"fallback" | "push" | "paused">("fallback");

  useEffect(() => {
    if (typeof WebSocket === "undefined") return;

    const queryKey = QK.alerts(undefined);
    let socket: WebSocket | undefined;
    let snapshotTimeout: ReturnType<typeof setTimeout> | undefined;
    let reconnectTimeout: ReturnType<typeof setTimeout> | undefined;
    let reconnectDelay = INITIAL_RECONNECT_MS;

    function closeSocket() {
      clearTimeout(snapshotTimeout);
      if (!socket) return;
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
      socket = undefined;
    }

    function reconnect() {
      reconnectTimeout = setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_MS);
    }

    function connect() {
      if (!hasSession() || isSessionExpired()) return;

      let ws: WebSocket;
      try {
        ws = new WebSocket(buildWsUrl());
      } catch {
        reconnect();
        return;
      }
      socket = ws;

      // Abrir el socket no confirma que el servidor haya aceptado la sesión.
      snapshotTimeout = setTimeout(disconnect, INITIAL_SNAPSHOT_TIMEOUT_MS);

      ws.onopen = () => {
        // La sesión va en la cookie con la que se abrió el socket.
        ws.send(JSON.stringify({ type: "auth" }));
      };

      ws.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message?.type !== "alerts" || !Array.isArray(message.data)) return;

        clearTimeout(snapshotTimeout);
        reconnectDelay = INITIAL_RECONNECT_MS;
        setStatus("push");
        // Evita que una consulta de respaldo en vuelo sobrescriba la lista recibida.
        void queryClient.cancelQueries({ queryKey, exact: true });
        queryClient.setQueryData<AlertItem[]>(queryKey, message.data);
      };

      function disconnect(event?: CloseEvent) {
        closeSocket();
        setStatus("fallback");
        if (event?.code !== CLOSE_UNAUTHORIZED) reconnect();
      }

      ws.onclose = disconnect;
      // El navegador emite `close` después de `error`.
    }

    function stop() {
      clearTimeout(reconnectTimeout);
      closeSocket();
    }

    function onPageHide() {
      stop();
      setStatus("paused");
    }

    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      reconnectDelay = INITIAL_RECONNECT_MS;
      setStatus("fallback");
      connect();
    }

    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    connect();

    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      stop();
    };
  }, [queryClient]);

  return status;
}
