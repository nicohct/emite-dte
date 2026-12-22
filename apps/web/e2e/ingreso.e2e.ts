import { expect, test } from '@playwright/test';
import { USUARIO_HUMO } from './rutas';

// Inicia sesión una vez por la pantalla de ingreso y guarda la cookie para el resto de la prueba.
test('ingreso con el usuario de prueba', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel(/correo/i).fill(USUARIO_HUMO.email);
  await page.getByLabel(/contraseña/i).fill(USUARIO_HUMO.clave);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Menú principal' })).toBeVisible();
  await page.context().storageState({ path: 'e2e/resultados/.sesion.json' });
});
