import { defineConfig, devices } from '@playwright/test';

/**
 * Prueba de humo de la web (docs/procedimientos.md, «Prueba de humo»): recorre todas las rutas
 * con un administrador de prueba y guarda una captura de cada una. Necesita la API levantada en
 * :3000 contra una base sembrada con `pnpm --filter @emite-dte/api sembrar-humo`.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts$/,
  // Playwright vacía esta carpeta al empezar; ids, sesión y capturas van al lado.
  outputDir: './e2e/resultados/playwright',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'e2e/informe' }]]
    : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    locale: 'es-CL',
    timezoneId: 'America/Santiago',
    viewport: { width: 1366, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'ingreso', testMatch: /ingreso\.e2e\.ts$/ },
    {
      name: 'escritorio',
      testMatch: /(humo|paleta)\.e2e\.ts$/,
      dependencies: ['ingreso'],
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/resultados/.sesion.json' },
    },
  ],
  webServer: {
    // La web compilada con el proxy /api → :3000 de vite.config.ts.
    command: 'pnpm exec vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
});
