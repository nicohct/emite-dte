import { describe, expect, it } from 'vitest';
import type { EmpresaCorreo } from '@emite-dte/database';
import type { PrismaService } from '../comun/comun.module';
import {
  EmpresasService,
  correosActivos,
  snapshotDesdeEmpresa,
  type EmpresaCompleta,
} from './empresas.service';

function correo(email: string, activo = true, origen: EmpresaCorreo['origen'] = 'manual') {
  return {
    id: email,
    empresaId: 'x',
    email,
    origen,
    activo,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

// Datos sintéticos: nunca clientes reales.
function empresa(extra: Partial<EmpresaCompleta> = {}): EmpresaCompleta {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    emisorId: '00000000-0000-0000-0000-000000000002',
    rut: '76000000-K',
    idExtranjero: null,
    razonSocial: 'Empresa de Prueba SpA',
    giro: 'Servicios de prueba con un giro largo que supera el límite',
    esCliente: true,
    esProveedor: false,
    tipoCliente: 'empresa',
    codigoPais: 'CL',
    emailDte: 'dte@prueba.test',
    condicionPago: 'credito',
    diasCredito: 30,
    notas: null,
    activo: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    direcciones: [
      {
        id: 'd1',
        empresaId: 'x',
        direccion: 'Calle Falsa 123',
        comuna: 'Providencia',
        ciudad: 'Santiago',
        esPrincipal: true,
      },
    ],
    contactos: [
      { id: 'c1', empresaId: 'x', nombre: 'Ana Prueba', email: null, telefono: null, cargo: null },
    ],
    correosDte: [correo('dte@prueba.test')],
    ...extra,
  };
}

describe('snapshotDesdeEmpresa', () => {
  it('arma el receptor con la dirección elegida y el giro truncado a 40 caracteres', () => {
    const e = empresa();
    expect(snapshotDesdeEmpresa(e, e.direcciones[0])).toEqual({
      rut: '76000000-K',
      razonSocial: 'Empresa de Prueba SpA',
      giro: 'Servicios de prueba con un giro largo qu',
      direccion: 'Calle Falsa 123',
      comuna: 'Providencia',
      ciudad: 'Santiago',
      contacto: 'Ana Prueba',
      correo: 'dte@prueba.test',
    });
  });

  it('omite lo vacío y respeta el contacto pedido', () => {
    const e = empresa({ giro: null, emailDte: null, contactos: [], correosDte: [] });
    const r = snapshotDesdeEmpresa(e, undefined, 'Pedro Prueba');
    expect(r).toEqual({
      rut: '76000000-K',
      razonSocial: 'Empresa de Prueba SpA',
      contacto: 'Pedro Prueba',
    });
  });

  it('el correo del documento es el primero activo; los desactivados no cuentan', () => {
    const e = empresa({
      correosDte: [
        correo('antigua@prueba.test', false),
        correo('casilla@prueba.test', true, 'sii'),
        correo('respaldo@prueba.test'),
      ],
    });
    expect(snapshotDesdeEmpresa(e, undefined).correo).toBe('casilla@prueba.test');
    expect(correosActivos(e)).toEqual(['casilla@prueba.test', 'respaldo@prueba.test']);
  });
});

describe('EmpresasService.listar con orden frecuentes', () => {
  const base = { correosDte: [], direcciones: [], contactos: [] };
  const filas = [
    { ...base, id: 'a', razonSocial: 'Alfa' },
    { ...base, id: 'b', razonSocial: 'Beta' },
    { ...base, id: 'c', razonSocial: 'Gamma' },
  ];
  const prisma = {
    cliente: {
      dte: {
        groupBy: async () => [
          { receptorId: 'c', _count: { _all: 9 } },
          { receptorId: 'b', _count: { _all: 2 } },
        ],
      },
      empresa: {
        findMany: async (args: {
          where: { AND: Array<{ id?: { in?: string[]; notIn?: string[] } }> };
          take?: number;
        }) => {
          const id = args.where.AND[1]!.id!;
          const r = filas.filter((f) => (id.in ? id.in.includes(f.id) : !id.notIn!.includes(f.id)));
          return args.take ? r.slice(0, args.take) : r;
        },
      },
    },
  };

  it('pone primero a quien más se le emitió y completa con el resto, en una sola página', async () => {
    const servicio = new EmpresasService(prisma as unknown as PrismaService);
    const r = await servicio.listar(
      { emisorId: 'e', activo: 'true', orden: 'frecuentes', direccion: 'asc' },
      { limit: 12 },
    );
    expect(r.data.map((e) => e.id)).toEqual(['c', 'b', 'a']);
    expect(r.next_cursor).toBeNull();
  });
});
