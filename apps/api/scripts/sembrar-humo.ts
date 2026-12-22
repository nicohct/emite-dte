/**
 * Siembra una base vacía con datos sintéticos para la prueba de humo de la web (apps/web/e2e):
 * un administrador con contraseña conocida, un emisor de prueba, un cliente, un proveedor, dos
 * productos, un borrador de factura, una cotización, una orden de compra y una importación.
 * Escribe los id creados en el archivo de `HUMO_SALIDA` para que la prueba abra sus fichas.
 *
 * Necesita la API levantada contra esa base (API_URL, por omisión http://localhost:3000) con
 * `API_KEY_ADMIN`, y `DATABASE_URL` para crear el usuario. Nunca contra una base real:
 *
 *   HUMO_SALIDA=/tmp/humo.json pnpm --filter @emite-dte/api sembrar-humo
 *
 * Sólo datos sintéticos (RUT de prueba, «Empresa de Prueba»); no llama al SII.
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { obtenerPrisma } from '@emite-dte/database';
import { hashClave } from '../src/auth/claves';

export const USUARIO_HUMO = { email: 'humo@example.com', clave: 'clave-de-humo-2026' };

function requerido(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta ${nombre}`);
  return valor;
}

async function api<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const base = process.env.API_URL ?? 'http://localhost:3000';
  const r = await fetch(`${base}/api/v1${ruta}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${requerido('API_KEY_ADMIN')}`,
      // Obligatorio al crear documentos; un valor nuevo por llamada.
      'idempotency-key': randomUUID(),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${ruta}: ${r.status} ${texto}`);
  return (texto ? JSON.parse(texto) : null) as T;
}

async function main(): Promise<void> {
  if (process.env.AMBIENTE === 'produccion' || process.env.AMBIENTE === 'certificacion') {
    throw new Error('sembrar-humo es sólo para bases de desarrollo o de CI');
  }
  const prisma = obtenerPrisma();
  try {
    const passwordHash = await hashClave(USUARIO_HUMO.clave);
    await prisma.usuario.upsert({
      where: { email: USUARIO_HUMO.email },
      create: {
        email: USUARIO_HUMO.email,
        nombre: 'Usuario de Prueba',
        rol: 'admin',
        passwordHash,
        debeCambiarClave: false,
      },
      update: { passwordHash, debeCambiarClave: false, activo: true, intentosFallidos: 0 },
    });
  } finally {
    await prisma.$disconnect();
  }

  const emisor = await api<{ id: string }>('POST', '/emisores', {
    rut: '76000000-0',
    razonSocial: 'Empresa de Prueba SpA',
    giro: 'Venta de equipos de prueba',
    actecos: [469000],
    direccion: 'Calle Falsa 123',
    comuna: 'Santiago',
    ciudad: 'Santiago',
    email: 'contacto@example.com',
    ambiente: 'certificacion',
  });
  const emisorId = emisor.id;

  const cliente = await api<{ id: string }>('POST', '/empresas', {
    emisorId,
    rut: '77777777-7',
    razonSocial: 'Cliente de Prueba Ltda',
    giro: 'Comercio',
    esCliente: true,
    emailDte: 'dte@example.com',
    direcciones: [
      { direccion: 'Avenida Siempre Viva 742', comuna: 'Providencia', ciudad: 'Santiago' },
    ],
  });
  const proveedor = await api<{ id: string }>('POST', '/empresas', {
    emisorId,
    rut: '96543210-8',
    razonSocial: 'Proveedor de Prueba S.A.',
    giro: 'Fabricación',
    esCliente: false,
    esProveedor: true,
    direcciones: [{ direccion: 'Camino Industrial 1000', comuna: 'Quilicura', ciudad: 'Santiago' }],
  });

  const producto = await api<{ id: string }>('POST', '/productos', {
    emisorId,
    codigo: 'EQ-001',
    nombre: 'Equipo de prueba',
    precioNeto: 150000,
    categoria: 'Equipos',
    controlaStock: true,
  });
  await api('POST', '/productos', {
    emisorId,
    codigo: 'SV-001',
    nombre: 'Servicio de prueba',
    tipo: 'servicio',
    unidad: 'HRS',
    precioNeto: 25000,
  });
  await api('POST', '/inventario/movimientos', {
    emisorId,
    productoId: producto.id,
    tipo: 'stock_inicial',
    cantidad: 10,
    costoUnitario: 90000,
  });

  const borrador = await api<{ id: string }>('POST', '/dtes', {
    emisorId,
    tipoDte: 33,
    receptor: { rut: '77777777-7' },
    items: [{ productoId: producto.id, cantidad: 2 }],
    emitir: false,
  });

  const cotizacion = await api<{ id: string }>('POST', '/cotizaciones', {
    emisorId,
    receptor: { rut: '77777777-7' },
    items: [{ productoCodigo: 'SV-001', cantidad: 4 }],
    condiciones: 'Entrega en 5 días hábiles.',
  });

  const orden = await api<{ id: string }>('POST', '/ordenes-compra', {
    emisorId,
    proveedorId: proveedor.id,
    moneda: 'USD',
    tipoCambio: 950,
    incoterm: 'FOB',
    items: [{ productoId: producto.id, cantidad: 5, precioUnitario: 80 }],
  });

  const importacion = await api<{ id: string }>('POST', '/importaciones', {
    emisorId,
    nombre: 'Importación de prueba',
    tipoCambio: 950,
    ordenCompraIds: [orden.id],
  });

  const ids = {
    emisorId,
    clienteId: cliente.id,
    proveedorId: proveedor.id,
    productoId: producto.id,
    dteId: borrador.id,
    cotizacionId: cotizacion.id,
    ordenCompraId: orden.id,
    importacionId: importacion.id,
  };
  const salida = process.env.HUMO_SALIDA;
  if (salida) writeFileSync(salida, JSON.stringify(ids, null, 2));
  console.log(JSON.stringify(ids));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
