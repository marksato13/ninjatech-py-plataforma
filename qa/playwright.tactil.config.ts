import { defineConfig } from "@playwright/test";

// Solo el grupo de navegación anónima. Nunca apuntar la suite general a producción.
export default defineConfig({
  testDir: "./e2e/publico",
  testMatch: "paginas.spec.ts",
  grep: /@tactil-publico\b/,
  forbidOnly: true,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL: "https://ninjasec-pe.duckdns.org",
    locale: "es-PE",
    timezoneId: "America/Lima",
    actionTimeout: 10_000,
  },
});
