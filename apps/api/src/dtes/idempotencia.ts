import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma, type Idempotencia, type PrismaClient } from '@emite-dte/database';
import { principalActual } from '../auth/contexto';
import { PrismaService } from '../comun/comun.module';

/** Plazo en que un reintento con la misma clave devuelve la misma respuesta. */
export const VIGENCIA_CLAVE_MS = 30 * 24 * 3600 * 1000;
/** Una petición en curso retiene la clave hasta este plazo; vencido, otra la retoma. */
const BLOQUEO_MS = 2 * 60 * 1000;

export type OperacionIdempotente = 'crear_dte' | 'emitir_dte' | 'editar_dte';

export interface PeticionIdempotente {
  /** Valor crudo del header `Idempotency-Key`. */
  clave: string | string[] | undefined;
  operacion: OperacionIdempotente;
  emisorId: string;
  /** Recurso de la ruta (el DTE en `emitir`). */
  recurso?: string;
  cuerpo?: unknown;
}

export interface Ejecucion {
  /** Documento que un intento anterior con esta clave alcanzó a crear antes de fallar. */
  dteIdPrevio: string | null;
  /** Ata el documento recién creado a la clave antes de seguir: un reintento lo retoma, no crea otro. */
  vincular(dteId: string): Promise<void>;
}

export interface Respuesta {
  status: number;
  /** JSON tal como se entrega: un reintento recibe exactamente los mismos bytes. */
  cuerpo: string;
  /** true: es la respuesta guardada de una petición anterior con la misma clave. */
  repetida: boolean;
}

/**
 * `Idempotency-Key` (docs/05). La clave queda acotada al emisor y a la credencial que llama; la
 * huella (operación, recurso y cuerpo canónico) impide reutilizarla para otra petición. La
 * respuesta exitosa se guarda y se devuelve tal cual ante un reintento. Si la petición falla sin
 * haber creado nada, la clave se libera; si alcanzó a crear el documento, la clave lo conserva y
 * el reintento lo retoma (lo emite si quedó en borrador) en vez de crear otro.
 */
@Injectable()
export class IdempotenciaService {
  constructor(private readonly prisma: PrismaService) {}

  async ejecutar<T extends { id: string }>(
    peticion: PeticionIdempotente,
    fn: (ejecucion: Ejecucion) => Promise<T>,
    status = 201,
  ): Promise<Respuesta> {
    const clave = leerClave(peticion.clave);
    const credencial = credencialActual();
    const huella = huellaDe(peticion.operacion, peticion.recurso, peticion.cuerpo);
    const db = this.prisma.cliente;

    const reserva = await this.reservar({
      emisorId: peticion.emisorId,
      credencial,
      clave,
      operacion: peticion.operacion,
      huella,
    });
    if ('repetida' in reserva) return reserva;
    const fila = reserva;

    let dteId = fila.dteId;
    try {
      const resultado = await fn({
        dteIdPrevio: fila.dteId,
        vincular: async (id) => {
          dteId = id;
          await db.idempotencia.update({ where: { id: fila.id }, data: { dteId: id } });
        },
      });
      dteId = resultado.id;
      const cuerpo = aTexto(resultado);
      await db.idempotencia.update({
        where: { id: fila.id },
        data: { estado: 'completada', status, respuesta: cuerpo, dteId: resultado.id },
      });
      return { status, cuerpo, repetida: false };
    } catch (error) {
      if (dteId) {
        // Ya hay un documento atado: se suelta el bloqueo y el reintento lo retoma.
        await db.idempotencia
          .update({ where: { id: fila.id }, data: { bloqueadaHasta: new Date(0) } })
          .catch(() => undefined);
      } else {
        // No se creó nada: la clave queda libre.
        await db.idempotencia.delete({ where: { id: fila.id } }).catch(() => undefined);
      }
      throw error;
    }
  }

  /** Inserta la clave o resuelve qué hacer con la existente. */
  private async reservar(datos: {
    emisorId: string;
    credencial: string;
    clave: string;
    operacion: OperacionIdempotente;
    huella: string;
  }): Promise<Idempotencia | Respuesta> {
    const db = this.prisma.cliente;
    for (let intento = 0; intento < 3; intento++) {
      const ahora = new Date();
      try {
        return await db.idempotencia.create({
          data: {
            ...datos,
            bloqueadaHasta: new Date(ahora.getTime() + BLOQUEO_MS),
            expiraEn: new Date(ahora.getTime() + VIGENCIA_CLAVE_MS),
          },
        });
      } catch (error) {
        if (!esDuplicado(error)) throw error;
      }
      const existente = await db.idempotencia.findUnique({
        where: {
          emisorId_credencial_clave: {
            emisorId: datos.emisorId,
            credencial: datos.credencial,
            clave: datos.clave,
          },
        },
      });
      if (!existente) continue; // la liberó otra petición entre medio
      if (existente.huella !== datos.huella) {
        throw new UnprocessableEntityException({
          error: {
            code: 'IDEMPOTENCY_KEY_REUTILIZADA',
            message: 'Esta Idempotency-Key ya se usó con otra petición; use una clave nueva',
          },
        });
      }
      if (existente.estado === 'completada') {
        return {
          status: existente.status ?? 201,
          cuerpo: existente.respuesta ?? 'null',
          repetida: true,
        };
      }
      // En curso: sólo se retoma si el intento anterior dejó de retenerla (falló o el proceso cayó).
      const tomada = await db.idempotencia.updateMany({
        where: { id: existente.id, estado: 'en_curso', bloqueadaHasta: { lt: ahora } },
        data: { bloqueadaHasta: new Date(ahora.getTime() + BLOQUEO_MS) },
      });
      if (tomada.count === 1) return existente;
      throw new ConflictException({
        error: {
          code: 'IDEMPOTENCIA_EN_CURSO',
          message:
            'Hay otra petición con esta Idempotency-Key en curso; reintente en unos segundos',
        },
      });
    }
    throw new ConflictException({
      error: { code: 'IDEMPOTENCIA_EN_CURSO', message: 'Reintente en unos segundos' },
    });
  }
}

/**
 * Valida el header. Acepta la forma simple (`pedido-123`) y la de Structured Fields del borrador
 * IETF (`"pedido-123"`). 1 a 255 caracteres ASCII visibles.
 */
export function leerClave(valor: string | string[] | undefined): string {
  const crudo = (Array.isArray(valor) ? valor.join(', ') : (valor ?? '')).trim();
  if (!crudo) {
    throw new BadRequestException({
      error: {
        code: 'IDEMPOTENCY_KEY_REQUERIDA',
        message: 'Falta el header Idempotency-Key (un valor único por documento, p. ej. un UUID)',
      },
    });
  }
  const clave = /^".*"$/.test(crudo) ? crudo.slice(1, -1) : crudo;
  if (!/^[\x21-\x7e]{1,255}$/.test(clave)) {
    throw new BadRequestException({
      error: {
        code: 'IDEMPOTENCY_KEY_INVALIDA',
        message: 'Idempotency-Key debe tener de 1 a 255 caracteres ASCII visibles, sin espacios',
      },
    });
  }
  return clave;
}

/** La credencial que llama: la clave se acota a ella (dos integraciones no comparten claves). */
export function credencialActual(): string {
  const p = principalActual();
  if (!p) throw new Error('Idempotencia fuera de una petición autenticada');
  if (p.tipo === 'admin') return 'admin';
  return `${p.tipo}:${p.id}`;
}

export function huellaDe(operacion: string, recurso: string | undefined, cuerpo: unknown): string {
  return createHash('sha256')
    .update(canonico({ operacion, recurso: recurso ?? null, cuerpo: cuerpo ?? null }))
    .digest('hex');
}

/** JSON con las llaves ordenadas: el mismo cuerpo con otro orden de campos es la misma petición. */
export function canonico(valor: unknown): string {
  return JSON.stringify(ordenar(valor));
}

function ordenar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(ordenar);
  if (valor && typeof valor === 'object' && Object.getPrototypeOf(valor) === Object.prototype) {
    const objeto = valor as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(objeto)
        .filter((k) => objeto[k] !== undefined)
        .sort()
        .map((k) => [k, ordenar(objeto[k])]),
    );
  }
  return valor;
}

/** La respuesta serializada como la ve el cliente (BigInt a número, Decimal y fechas a texto). */
export function aTexto(valor: unknown): string {
  return JSON.stringify(valor, (_k, v: unknown) => (typeof v === 'bigint' ? Number(v) : v));
}

/** Borra las claves vencidas (barrido del worker). */
export async function purgarIdempotencia(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.idempotencia.deleteMany({
    where: { expiraEn: { lt: new Date() } },
  });
  return count;
}

function esDuplicado(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
