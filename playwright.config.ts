import { defineConfig, devices } from "@playwright/test";
import { PUERTO_APP, PUERTO_AUTH, urlBase } from "./tests/e2e/ambiente";

// Flujos en pantalla contra un PostgreSQL real y una imitación de Supabase Auth (tests/e2e/preparar.ts).
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { ...devices["Desktop Chrome"], deviceScaleFactor: process.env.CAPTURAS ? 2 : 1, baseURL: `http://localhost:${PUERTO_APP}`, locale: "es-MX", timezoneId: "America/Mexico_City", trace: "retain-on-failure" },
  webServer: [
    { command: "tsx tests/e2e/preparar.ts", url: `http://127.0.0.1:${PUERTO_AUTH}/listo`, reuseExistingServer: false },
    {
      command: `next build && next start -p ${PUERTO_APP}`,
      url: `http://localhost:${PUERTO_APP}/entrar`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: urlBase(),
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PUERTO_AUTH}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "prueba",
      },
    },
  ],
});
