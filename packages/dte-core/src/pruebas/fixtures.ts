import type { DocumentoDte } from '../tipos';

// Datos sintéticos. El RUT 76000000-0 es válido en módulo 11 pero no pertenece a nadie conocido.
export const EMISOR_PRUEBA = {
  rut: '76000000-0',
  razonSocial: 'EMPRESA DE PRUEBA SPA',
  giro: 'VENTA AL POR MAYOR DE PRODUCTOS DE PRUEBA',
  actecos: [469000],
  direccion: 'CALLE FALSA 123',
  comuna: 'Santiago',
  ciudad: 'Santiago',
  telefono: '900000000',
  correo: 'dte@ejemplo.test',
};

export const RECEPTOR_PRUEBA = {
  rut: '60803000-K',
  razonSocial: 'SERVICIO DE IMPUESTOS INTERNOS',
  giro: 'GOBIERNO',
  direccion: 'TEATINOS 120',
  comuna: 'Santiago',
  ciudad: 'Santiago',
};

export function facturaPrueba(extra: Partial<DocumentoDte> = {}): DocumentoDte {
  return {
    tipo: 33,
    folio: 15,
    fechaEmision: '2026-10-20',
    formaPago: 1,
    emisor: EMISOR_PRUEBA,
    receptor: RECEPTOR_PRUEBA,
    items: [{ nombre: 'Servicio de prueba', cantidad: 1, unidad: 'UN', precioUnitario: 1000 }],
    ...extra,
  };
}
