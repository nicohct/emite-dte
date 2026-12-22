import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { z } from 'zod';
import { concedido, exigirEmisor } from '../auth/contexto';
import { Alcance, Permiso } from '../auth/decoradores';
import { PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { esperaEstado, listarPendientes } from '../envios/pendientes';
import { diaChile, emisoresARevisar, evaluar } from '../folios/vencimientos';
import { RegistroModule } from '../registro/registro.module';
import { RegistroService } from '../registro/registro.service';

export const esquemaConsultaInicio = z.object({ emisorId: z.string().uuid() });

/** Algo que el usuario puede resolver hoy, con su enlace. `cantidad` 0 no se envía. */
export interface Pendiente {
  clave: string;
  area: 'ventas' | 'compras' | 'finanzas' | 'configuracion';
  cantidad: number;
  texto: string;
  enlace: string;
  /** alta: algo se pierde o queda trabado si no se atiende. */
  urgencia: 'alta' | 'normal';
}

export interface Alerta {
  clave: string;
  nivel: 1 | 2 | 3;
  titulo: string;
  texto: string;
  enlace: string;
}

export interface ResumenInicio {
  pendientes: Pendiente[];
  alertas: Alerta[];
  ultimosClientes: Array<{
    empresaId: string;
    razonSocial: string;
    rut: string;
    ultimoDteId: string;
    tipoDte: number;
    fecha: string;
    montoTotal: number;
  }> | null;
  indicadores: {
    mes: string;
    ventas: { documentos: number; neto: number; total: number } | null;
    iva: { estimado: number; fechaPago: string } | null;
  };
  puestaEnMarcha: { certificado: boolean; caf: boolean; plantilla: boolean } | null;
}

const VENTAS = [33, 34, 56];
const NOTAS_CREDITO = [61];
const NO_CUENTAN = ['borrador', 'descartado', 'rechazado', 'anulado', 'folio_anulado'] as const;

function sumarDias(dia: string, dias: number): Date {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d;
}

/**
 * Inicio orientado a tareas: lo pendiente de hoy con su enlace, alertas,
 * últimos clientes e indicadores del mes de un emisor, en una sola respuesta. Cada sección sale
 * sólo si la credencial puede ver esa área (ADR-033).
 */
@Injectable()
export class InicioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registro: RegistroService,
  ) {}

  async resumen(emisorId: string): Promise<ResumenInicio> {
    exigirEmisor(emisorId);
    const db = this.prisma.cliente;
    const emisor = await db.emisor.findUniqueOrThrow({
      where: { id: emisorId },
      select: { id: true, ambiente: true },
    });
    const hoy = diaChile(new Date());
    const mes = hoy.slice(0, 7);
    const base = { emisorId, ambiente: emisor.ambiente };
    const ventas = concedido('ventas:ver');
    const compras = concedido('compras:ver');
    const finanzas = concedido('finanzas:ver');
    const configuracion = concedido('configuracion:ver');

    const pendientes: Pendiente[] = [];
    const sumar = (p: Pendiente) => p.cantidad > 0 && pendientes.push(p);

    if (ventas) {
      const [envios, rechazados, borradores, sinCorreo, cotizaciones] = await Promise.all([
        listarPendientes(db, emisorId),
        db.dte.count({
          where: {
            ...base,
            origen: 'propio',
            estado: 'rechazado',
            updatedAt: { gte: sumarDias(hoy, -30) },
          },
        }),
        db.dte.count({ where: { ...base, estado: 'borrador' } }),
        db.dte.count({
          where: {
            ...base,
            origen: 'propio',
            estado: { in: ['aceptado', 'aceptado_reparos'] },
            enviadoReceptorEn: null,
            fechaEmision: { gte: sumarDias(hoy, -30) },
          },
        }),
        db.cotizacion.count({ where: { emisorId, estado: 'aceptada' } }),
      ]);
      // Mismo criterio que «Envíos pendientes»: sin trabajo vivo en la cola.
      const atascados = envios.filter((p) =>
        esperaEstado(p) ? !p.consultaEnCola && !p.envioEnCola : !p.envioEnCola,
      ).length;
      sumar({
        clave: 'envios-atascados',
        area: 'ventas',
        cantidad: atascados,
        texto:
          atascados === 1 ? 'documento sin respuesta del SII' : 'documentos sin respuesta del SII',
        enlace: '/envios',
        urgencia: 'alta',
      });
      sumar({
        clave: 'rechazados',
        area: 'ventas',
        cantidad: rechazados,
        texto:
          rechazados === 1
            ? 'documento rechazado por el SII (30 días)'
            : 'documentos rechazados por el SII (30 días)',
        enlace: '/documentos?estado=rechazado',
        urgencia: 'alta',
      });
      sumar({
        clave: 'borradores',
        area: 'ventas',
        cantidad: borradores,
        texto: borradores === 1 ? 'borrador por emitir' : 'borradores por emitir',
        enlace: '/documentos?estado=borrador',
        urgencia: 'normal',
      });
      sumar({
        clave: 'sin-correo',
        area: 'ventas',
        cantidad: sinCorreo,
        texto:
          sinCorreo === 1 ? 'aceptado sin enviar al cliente' : 'aceptados sin enviar al cliente',
        enlace: '/documentos?estado=aceptado,aceptado_reparos',
        urgencia: 'normal',
      });
      sumar({
        clave: 'cotizaciones-aceptadas',
        area: 'ventas',
        cantidad: cotizaciones,
        texto:
          cotizaciones === 1
            ? 'cotización aceptada sin facturar'
            : 'cotizaciones aceptadas sin facturar',
        enlace: '/cotizaciones?estado=aceptada',
        urgencia: 'normal',
      });
    }

    if (compras) {
      const [porVencer, ordenes] = await Promise.all([
        db.dteRecibido.count({
          where: {
            emisorId,
            estado: 'pendiente',
            plazoReclamo: { gte: sumarDias(hoy, 0), lte: sumarDias(hoy, 3) },
          },
        }),
        db.ordenCompra.count({ where: { emisorId, estado: 'confirmada' } }),
      ]);
      sumar({
        clave: 'reclamo-por-vencer',
        area: 'compras',
        cantidad: porVencer,
        texto:
          porVencer === 1
            ? 'recibido con plazo de reclamo por vencer'
            : 'recibidos con plazo de reclamo por vencer',
        enlace: '/recibidos',
        urgencia: 'alta',
      });
      sumar({
        clave: 'ordenes-sin-recepcion',
        area: 'compras',
        cantidad: ordenes,
        texto:
          ordenes === 1
            ? 'orden de compra confirmada sin recepción'
            : 'órdenes de compra confirmadas sin recepción',
        enlace: '/ordenes-compra?estado=confirmada',
        urgencia: 'normal',
      });
    }

    const alertas: Alerta[] = [];
    if (compras) {
      // Facturas que se pueden aceptar o reclamar en el SII y cuyo plazo vence en 2 días o menos:
      // pasado el plazo quedan aceptadas aunque no se hayan revisado.
      const urgentes = await db.dteRecibido.findMany({
        where: {
          emisorId,
          estado: 'pendiente',
          tipoDte: { in: [33, 34, 43] },
          plazoReclamo: { gte: sumarDias(hoy, 0), lte: sumarDias(hoy, 2) },
        },
        select: { plazoReclamo: true },
        orderBy: { plazoReclamo: 'asc' },
      });
      if (urgentes.length > 0) {
        const primero = urgentes[0]!.plazoReclamo.toISOString().slice(0, 10);
        const vence = primero === hoy ? 'hoy' : `el ${primero.slice(8, 10)}-${primero.slice(5, 7)}`;
        alertas.push({
          clave: `reclamo-2-dias:${hoy}`,
          nivel: primero === hoy ? 3 : 2,
          titulo:
            urgentes.length === 1
              ? `1 factura recibida: el plazo para reclamar vence ${vence}`
              : `${urgentes.length} facturas recibidas con plazo para reclamar de 2 días o menos`,
          texto:
            'Revíselas y acéptelas o reclámelas en el SII; pasado el plazo quedan aceptadas aunque no se hayan revisado.',
          enlace: '/recibidos',
        });
      }
    }
    if (configuracion) {
      const revisados = await emisoresARevisar(db, [emisor.ambiente], emisorId);
      for (const v of evaluar(revisados, hoy)) {
        alertas.push({
          clave: v.clave,
          nivel: Math.min(3, Math.max(1, v.nivel)) as 1 | 2 | 3,
          titulo: v.titulo.charAt(0).toUpperCase() + v.titulo.slice(1),
          texto: v.texto,
          enlace: '/folios',
        });
      }
    }

    let iva: ResumenInicio['indicadores']['iva'] = null;
    if (finanzas) {
      const anterior = new Date(`${mes}-01T00:00:00Z`);
      anterior.setUTCMonth(anterior.getUTCMonth() - 1);
      const periodoAnterior = anterior.toISOString().slice(0, 7);
      try {
        const [delMes, porPagar] = await Promise.all([
          this.registro.iva(emisorId, mes),
          this.registro.iva(emisorId, periodoAnterior),
        ]);
        iva = { estimado: delMes.totalAPagar, fechaPago: delMes.fechaPago };
        const dias = Math.round(
          (new Date(`${porPagar.fechaPago}T00:00:00Z`).getTime() - sumarDias(hoy, 0).getTime()) /
            86_400_000,
        );
        if (dias >= 0 && dias <= 10) {
          alertas.push({
            clave: `f29:${periodoAnterior}`,
            nivel: dias <= 3 ? 2 : 1,
            titulo: `F29 de ${periodoAnterior}: vence el ${porPagar.fechaPago}`,
            texto: `IVA estimado a pagar: $${porPagar.totalAPagar.toLocaleString('es-CL')}. La declaración se hace en sii.cl.`,
            enlace: `/registro?periodo=${periodoAnterior}`,
          });
        }
      } catch {
        // Sin registro cargado el cálculo puede fallar: Inicio se muestra igual.
      }
    }

    let indicadoresVentas: ResumenInicio['indicadores']['ventas'] = null;
    let ultimosClientes: ResumenInicio['ultimosClientes'] = null;
    if (ventas) {
      const desde = new Date(`${mes}-01T00:00:00Z`);
      const filtro = {
        ...base,
        estado: { notIn: [...NO_CUENTAN] },
        fechaEmision: { gte: desde },
      };
      const [suma, resta, recientes] = await Promise.all([
        db.dte.aggregate({
          where: { ...filtro, tipoDte: { in: VENTAS } },
          _sum: { montoNeto: true, montoExento: true, montoTotal: true },
          _count: true,
        }),
        db.dte.aggregate({
          where: { ...filtro, tipoDte: { in: NOTAS_CREDITO } },
          _sum: { montoNeto: true, montoExento: true, montoTotal: true },
        }),
        db.dte.findMany({
          where: {
            ...base,
            origen: 'propio',
            tipoDte: { in: [33, 34] },
            estado: { notIn: [...NO_CUENTAN] },
            receptorId: { not: null },
          },
          orderBy: [{ fechaEmision: 'desc' }, { createdAt: 'desc' }],
          distinct: ['receptorId'],
          take: 5,
          select: {
            id: true,
            tipoDte: true,
            fechaEmision: true,
            montoTotal: true,
            receptorId: true,
            receptor: { select: { razonSocial: true, rut: true } },
          },
        }),
      ]);
      const n = (v: bigint | null | undefined) => Number(v ?? 0n);
      indicadoresVentas = {
        documentos: suma._count,
        neto:
          n(suma._sum.montoNeto) +
          n(suma._sum.montoExento) -
          n(resta._sum.montoNeto) -
          n(resta._sum.montoExento),
        total: n(suma._sum.montoTotal) - n(resta._sum.montoTotal),
      };
      ultimosClientes = recientes.map((d) => ({
        empresaId: d.receptorId!,
        razonSocial: d.receptor?.razonSocial ?? '',
        rut: d.receptor?.rut ?? '',
        ultimoDteId: d.id,
        tipoDte: d.tipoDte,
        fecha: d.fechaEmision.toISOString().slice(0, 10),
        montoTotal: Number(d.montoTotal),
      }));
    }

    let puestaEnMarcha: ResumenInicio['puestaEnMarcha'] = null;
    if (configuracion) {
      const [certificados, cafs, plantillas] = await Promise.all([
        db.certificado.count({ where: { emisorId, activo: true } }),
        db.caf.count({ where: { emisorId, ambiente: emisor.ambiente } }),
        db.plantilla.count({ where: { emisorId } }),
      ]);
      const estado = { certificado: certificados > 0, caf: cafs > 0, plantilla: plantillas > 0 };
      if (!estado.certificado || !estado.caf || !estado.plantilla) puestaEnMarcha = estado;
    }

    pendientes.sort((a, b) => (a.urgencia === b.urgencia ? 0 : a.urgencia === 'alta' ? -1 : 1));
    alertas.sort((a, b) => b.nivel - a.nivel);
    return {
      pendientes,
      alertas,
      ultimosClientes,
      indicadores: { mes, ventas: indicadoresVentas, iva },
      puestaEnMarcha,
    };
  }
}

@Controller('inicio')
export class InicioController {
  constructor(private readonly inicio: InicioService) {}

  /** Inicio de un emisor: cada sección según los permisos de quien pregunta. */
  @Get()
  @Alcance('dte:leer')
  @Permiso('ventas:ver', 'compras:ver', 'finanzas:ver', 'configuracion:ver')
  resumen(@Query() query: unknown) {
    return this.inicio.resumen(validar(esquemaConsultaInicio, query).emisorId);
  }
}

@Module({
  imports: [RegistroModule],
  controllers: [InicioController],
  providers: [InicioService],
})
export class InicioModule {}
