import { describe, expect, it } from 'vitest';
import { leerContribuyenteAutorizado } from './portal-sii';

// Forma de la página CONSULTA CONTRIBUYENTES AUTORIZADOS (ce_consulta_e), con datos de prueba.
const fila = (etiqueta: string, valor: string) =>
  `<tr>\n   <td width="200" align="left"><font class="texto">\n   &nbsp;  ${etiqueta}\n   </font></td>\n   <td width="400" align="left"><font class="texto">\n   &nbsp;  ${valor}\n   </font></td></tr>`;
const ficha = (correo: string) =>
  `<html><body><table width="630"><tr><td align="justify"><font class="texto">Los antecedentes del Contribuyente son :<br></font></td></tr></table>` +
  `<table border="1">${fila('Rut', '76000000-k')}${fila('Raz&oacute;n Social/Nombres', 'EMPRESA DE PRUEBA SPA')}` +
  `${fila('N\xb0 Resoluci&oacute;n', '80')}${fila('Fecha Resoluci&oacute;n', '22-08-2014')}${fila('Mail de contacto', correo)}</table></body></html>`;

describe('leerContribuyenteAutorizado', () => {
  it('lee la ficha con la casilla de intercambio', () => {
    expect(leerContribuyenteAutorizado(ficha('DTE@Empresa.example'))).toEqual({
      rut: '76000000-K',
      razonSocial: 'EMPRESA DE PRUEBA SPA',
      nroResolucion: 80,
      fechaResolucion: '2014-08-22',
      correoIntercambio: 'dte@empresa.example',
    });
  });

  it('sin un correo válido, la casilla queda vacía', () => {
    expect(leerContribuyenteAutorizado(ficha('&nbsp;'))?.correoIntercambio).toBeNull();
  });

  it('un RUT que no es contribuyente autorizado es null', () => {
    expect(
      leerContribuyenteAutorizado(
        '<p>No ha sido posible completar su solicitud. Esto debido a que el rut consultado no es un Contribuyente autorizado .</p>',
      ),
    ).toBeNull();
  });

  it('otra página es un error, no una ficha vacía', () => {
    expect(() =>
      leerContribuyenteAutorizado('<html><title>Seleccionar empresa</title></html>'),
    ).toThrow(/ficha/);
  });
});
