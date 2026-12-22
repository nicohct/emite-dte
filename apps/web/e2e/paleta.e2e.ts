import { expect, test } from '@playwright/test';

// Ctrl+K abre la paleta, busca una pantalla y navega; «+ Nuevo» abre la ficha vacía de cliente.
test('paleta de comandos y «+ Nuevo»', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Menú principal' })).toBeVisible();

  await page.keyboard.press('Control+k');
  const buscador = page.getByPlaceholder('Buscar cliente, producto, folio o pantalla…');
  await expect(buscador).toBeVisible();
  await buscador.fill('de Prueba');
  await expect(page.getByRole('option', { name: /^Cliente de Prueba Ltda/ })).toBeVisible();
  await page.screenshot({ path: 'e2e/resultados/capturas/paleta.png' });
  await buscador.fill('Folios');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/folios$/);

  await page.getByRole('button', { name: 'Nuevo', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Cliente', exact: true }).click();
  await expect(page).toHaveURL(/\/clientes$/);
  await expect(page.getByRole('heading', { name: 'Nueva empresa' })).toBeVisible();
  expect(errores).toEqual([]);
});
