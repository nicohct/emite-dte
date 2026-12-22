import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@emite-dte/database';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../comun/comun.module';
import { esquemaProducto, esquemaProductoParcial } from './productos.schemas';
import {
  ProductosService,
  campoCsv,
  categoriaCanonica,
  normalizarAlias,
  sinEscape,
} from './productos.service';

const PRODUCTO = {
  id: '00000000-0000-0000-0000-0000000000aa',
  emisorId: 'e',
  codigo: 'SRV-01',
  nombre: 'Servicio de prueba',
  descripcion: 'Descripción del catálogo',
  tipo: 'servicio',
  unidad: 'HRS',
  precioNeto: new Prisma.Decimal('4201.68'),
  exento: false,
  impuestoAdicionalCodigo: null,
  categoria: null,
  activo: true,
  origen: 'manual',
  fusionadoEnId: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
};

function servicio(): ProductosService {
  const prisma = {
    cliente: { producto: { findMany: async () => [PRODUCTO] } },
  } as unknown as PrismaService;
  return new ProductosService(prisma);
}

describe('ProductosService.resolverItems', () => {
  it('completa la línea desde el catálogo y deja mandar lo que trae la línea', async () => {
    const [desdeCatalogo, conPrecio] = await servicio().resolverItems('e', [
      { productoCodigo: 'SRV-01', cantidad: 2 },
      { productoId: PRODUCTO.id, cantidad: 1, precioUnitario: 1000, descripcion: 'Otra' },
    ]);
    expect(desdeCatalogo).toEqual({
      cantidad: 2,
      codigo: 'SRV-01',
      nombre: 'Servicio de prueba',
      descripcion: 'Descripción del catálogo',
      unidad: 'HRS',
      precioUnitario: 4201.68,
      exento: false,
      productoId: PRODUCTO.id,
    });
    expect(conPrecio).toMatchObject({ precioUnitario: 1000, descripcion: 'Otra' });
  });

  it('rechaza productos que no existen y líneas sin precio', async () => {
    await expect(
      servicio().resolverItems('e', [{ productoCodigo: 'NO-EXISTE', cantidad: 1 }]),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      servicio().resolverItems('e', [{ nombre: 'Sin precio', cantidad: 1 }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

function conCatalogo(filas: Array<Partial<typeof PRODUCTO> & { id: string }>): ProductosService {
  const prisma = {
    cliente: {
      producto: {
        findMany: async () => filas.map((f) => ({ ...PRODUCTO, ...f })),
      },
      $queryRaw: async () => [
        {
          productoId: 'p2',
          documentos: 7,
          cantidad: 12.5,
          ultimaVez: new Date('2026-09-01'),
          clientes: 3,
        },
      ],
    },
  } as unknown as PrismaService;
  return new ProductosService(prisma);
}

describe('normalizarAlias', () => {
  it('iguala mayúsculas, tildes, signos y espacios', () => {
    expect(normalizarAlias('  Instalación  eléctrica-básica ')).toBe(
      'INSTALACION ELECTRICA BASICA',
    );
    expect(normalizarAlias('SRV-01')).toBe('SRV 01');
    expect(normalizarAlias('---')).toBe('');
  });
});

describe('ProductosService.duplicados', () => {
  it('agrupa por nombre normalizado con el más usado primero y luego por código', async () => {
    const grupos = await conCatalogo([
      { id: 'p1', codigo: 'A-1', nombre: 'Cable UTP cat 6' },
      { id: 'p2', codigo: 'A-2', nombre: 'CABLE UTP CAT. 6' },
      { id: 'p3', codigo: 'b 7', nombre: 'Otro' },
      { id: 'p4', codigo: 'B-7', nombre: 'Distinto' },
      { id: 'p5', codigo: 'C', nombre: 'Único' },
    ]).duplicados('e');
    expect(grupos.map((g) => [g.motivo, g.productos.map((p) => p.id)])).toEqual([
      ['nombre', ['p2', 'p1']],
      ['codigo', ['p3', 'p4']],
    ]);
    expect(grupos[0]!.productos[0]!.uso).toEqual({
      documentos: 7,
      cantidad: 12.5,
      ultimaVez: new Date('2026-09-01'),
      clientes: 3,
    });
  });
});

describe('ProductosService.obtener', () => {
  it('dice cuántos movimientos de inventario tiene el producto', async () => {
    const prisma = {
      cliente: {
        producto: {
          findUnique: async () => ({
            ...PRODUCTO,
            controlaStock: false,
            stock: new Prisma.Decimal(0),
            costoPromedio: new Prisma.Decimal(0),
            precios: [{ precioNeto: new Prisma.Decimal('4201.68'), vigenteDesde: new Date(0) }],
          }),
        },
        movimientoInventario: { count: async () => 3 },
        $queryRaw: async () => [],
      },
    } as unknown as PrismaService;
    const detalle = await new ProductosService(prisma).obtener(PRODUCTO.id);
    expect(detalle).toMatchObject({ controlaStock: false, movimientosInventario: 3 });
    expect(detalle.precios).toEqual([{ precioNeto: 4201.68, vigenteDesde: new Date(0) }]);
  });
});

describe('esquemaProductoParcial', () => {
  it('quita la categoría con null y adopta un histórico con origen manual', () => {
    expect(esquemaProductoParcial.parse({ categoria: null, origen: 'manual' })).toEqual({
      categoria: null,
      origen: 'manual',
    });
    expect(esquemaProductoParcial.parse({ categoria: ' Cables ' })).toEqual({
      categoria: 'Cables',
    });
    expect(esquemaProductoParcial.parse({})).toEqual({});
  });

  it('no admite volver al historial ni marcar otro origen', () => {
    expect(esquemaProductoParcial.safeParse({ origen: 'historial' }).success).toBe(false);
    expect(esquemaProductoParcial.safeParse({ origen: 'csv' }).success).toBe(false);
  });

  it('al crear no se elige el origen ni vale una categoría nula', () => {
    const base = {
      emisorId: '00000000-0000-4000-8000-000000000001',
      codigo: 'A-1',
      nombre: 'Producto de prueba',
      precioNeto: 1000,
    };
    expect(esquemaProducto.parse({ ...base, origen: 'historial' })).not.toHaveProperty('origen');
    expect(esquemaProducto.safeParse({ ...base, categoria: null }).success).toBe(false);
  });
});

describe('ProductosService.exportarCsv', () => {
  it('entrega UTF-8 con BOM, separado por ; con el uso y las columnas de depuración vacías', async () => {
    const csv = (
      await conCatalogo([{ id: 'p2', codigo: 'A;2', nombre: 'Cable "plano"' }]).exportarCsv('e')
    ).toString('utf8');
    const [cabecera, fila] = csv.split('\r\n');
    expect(cabecera!.startsWith('﻿codigo;nombre;')).toBe(true);
    expect(cabecera).toContain(';fusionar_en;codigo_nuevo');
    expect(fila).toBe(
      '"A;2";"Cable ""plano""";Descripción del catálogo;servicio;HRS;4201,68;no;;;;;si;manual;;7;12,5;2026-09-01;3;;',
    );
  });
});

describe('campoCsv y sinEscape', () => {
  it('protege lo que una planilla tomaría por fórmula y la importación lo recupera', () => {
    expect(campoCsv('=SUMA(A1)')).toBe("'=SUMA(A1)");
    expect(campoCsv('-Mopa 16')).toBe("'-Mopa 16");
    expect(campoCsv('a;b')).toBe('"a;b"');
    expect(sinEscape("'=SUMA(A1)")).toBe('=SUMA(A1)');
    expect(sinEscape("'Apóstrofo normal")).toBe("'Apóstrofo normal");
    expect(sinEscape(undefined)).toBeUndefined();
  });
});

describe('categoriaCanonica', () => {
  const tx = (categorias: string[]) =>
    ({
      producto: { findMany: async () => categorias.map((categoria) => ({ categoria })) },
    }) as unknown as Parameters<typeof categoriaCanonica>[0];

  it('usa la grafía existente si coincide sin mayúsculas ni tildes', async () => {
    expect(await categoriaCanonica(tx(['Cables', 'Electrónica']), 'e', 'cables')).toBe('Cables');
    expect(await categoriaCanonica(tx(['Electrónica']), 'e', 'ELECTRONICA')).toBe('Electrónica');
  });

  it('deja una categoría nueva tal cual y pasa undefined y null sin tocar', async () => {
    expect(await categoriaCanonica(tx(['Cables']), 'e', 'Tornillos')).toBe('Tornillos');
    expect(await categoriaCanonica(tx(['Cables']), 'e', undefined)).toBeUndefined();
    expect(await categoriaCanonica(tx(['Cables']), 'e', null)).toBeNull();
    expect(await categoriaCanonica(tx(['Cables']), 'e', '')).toBeNull();
  });
});
