import { expect, test } from '@playwright/test';
import { leerIds, rutas } from './rutas';

/**
 * Prueba de humo: cada ruta carga sin errores de JavaScript ni respuestas 5xx de la API, sin el
 * aviso «No se pudo contactar la API» y sin caer en «Página no encontrada». Guarda una captura
 * de página completa por ruta en e2e/resultados/capturas (el CI la sube como artefacto).
 */
/**
 * Mensajes de consola que no son fallas: los 4xx de la API ya los muestra la pantalla, y la vista
 * previa de plantillas va en un iframe sin scripts a propósito (el HTML del PDF no debe correr).
 */
function esperado(texto: string): boolean {
  return (
    texto.startsWith('Failed to load resource') ||
    texto.startsWith("Blocked script execution in 'about:srcdoc'")
  );
}

/** Rutas que además se capturan en tema oscuro. */
const EN_OSCURO = new Set([
  'inicio',
  'clientes',
  'componentes',
  'documentos',
  'documento',
  'emitir',
  'roles',
]);

for (const { nombre, ruta } of rutas(leerIds())) {
  test(`${nombre} (${ruta})`, async ({ page }) => {
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(`JavaScript: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !esperado(m.text())) errores.push(`consola: ${m.text()}`);
    });
    page.on('response', (r) => {
      if (r.url().includes('/api/') && r.status() >= 500) {
        errores.push(`API ${r.status()}: ${r.request().method()} ${new URL(r.url()).pathname}`);
      }
    });

    await page.goto(ruta);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('navigation', { name: 'Menú principal' })).toBeVisible();
    await expect(page.getByText('Página no encontrada')).toHaveCount(0);
    await expect(page.getByText('No se pudo contactar la API')).toHaveCount(0);
    await page.screenshot({ path: `e2e/resultados/capturas/${nombre}.png`, fullPage: true });
    if (EN_OSCURO.has(nombre)) {
      // Tema «según el sistema» con el sistema en oscuro.
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.screenshot({
        path: `e2e/resultados/capturas/${nombre}-oscuro.png`,
        fullPage: true,
      });
    }
    expect(errores).toEqual([]);
  });
}
