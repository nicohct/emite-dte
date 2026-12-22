import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Certificado, Emisor } from '@emite-dte/database';
import { cargarCertificado, unidadSiiDeComuna, type CertificadoCargado } from '@emite-dte/dte-core';
import { emisoresPermitidos, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { CifradorService, PrismaService } from '../comun/comun.module';
import { cargarConfig } from '../config';
import type { DatosEmisor, DatosEmisorParcial } from './emisores.schemas';

export interface CertificadoPublico {
  id: string;
  rutTitular: string;
  nombreTitular: string;
  vigenteDesde: Date;
  vigenteHasta: Date;
  activo: boolean;
}

@Injectable()
export class EmisoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cifrador: CifradorService,
  ) {}

  listar(): Promise<Emisor[]> {
    const permitidos = emisoresPermitidos();
    return this.prisma.cliente.emisor.findMany({
      where: permitidos ? { id: { in: [...permitidos] } } : undefined,
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Unidad del SII de una comuna según la tabla de oficinas (sugerencia para «Datos del emisor»;
   * el emisor la confirma en sii.cl). `unidad` null si la comuna no está en la tabla.
   */
  unidadSii(comuna: string): { comuna: string; unidad: string | null } {
    return { comuna, unidad: unidadSiiDeComuna(comuna) };
  }

  async obtener(id: string): Promise<Emisor> {
    exigirEmisor(id);
    const emisor = await this.prisma.cliente.emisor.findUnique({ where: { id } });
    if (!emisor) throw new NotFoundException(`Emisor ${id} no existe`);
    return emisor;
  }

  async crear(datos: DatosEmisor): Promise<Emisor> {
    verificarAmbiente(datos.ambiente);
    const existente = await this.prisma.cliente.emisor.findUnique({ where: { rut: datos.rut } });
    if (existente) throw new ConflictException(`Ya existe un emisor con RUT ${datos.rut}`);
    return this.prisma.cliente.emisor.create({
      data: {
        ...datos,
        fechaResolucion: datos.fechaResolucion
          ? new Date(`${datos.fechaResolucion}T00:00:00Z`)
          : null,
      },
    });
  }

  /** Actualiza datos tributarios y de contacto (el RUT no cambia). */
  async actualizar(id: string, datos: DatosEmisorParcial): Promise<Emisor> {
    if (datos.ambiente) verificarAmbiente(datos.ambiente);
    const antes = await this.obtener(id);
    const { fechaResolucion, ...resto } = datos;
    return this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.emisor.update({
        where: { id },
        data: {
          ...resto,
          ...(fechaResolucion !== undefined
            ? {
                fechaResolucion: fechaResolucion ? new Date(`${fechaResolucion}T00:00:00Z`) : null,
              }
            : {}),
        },
      });
      // Sin la plantilla (con logo puede pesar cientos de KB): sólo los datos tributarios.
      const sinPlantilla = (e: Emisor) => ({ ...e, plantillaConfig: undefined });
      await auditar(tx, 'emisores', id, 'actualizar', sinPlantilla(antes), sinPlantilla(despues));
      return despues;
    });
  }

  /** Valida el PFX con la clave, lo cifra y lo deja como único certificado activo del emisor. */
  async cargarCertificado(
    emisorId: string,
    pfx: Buffer,
    clave: string,
  ): Promise<CertificadoPublico> {
    await this.obtener(emisorId);
    const cargado = cargarCertificado(pfx, clave);
    const cifrador = this.cifrador.get();
    const creado = await this.prisma.cliente.$transaction(async (tx) => {
      await tx.certificado.updateMany({
        where: { emisorId, activo: true },
        data: { activo: false },
      });
      return tx.certificado.create({
        data: {
          emisorId,
          rutTitular: cargado.rut,
          nombreTitular: repararUtf8(cargado.nombre),
          pfxCifrado: cifrador.cifrar(pfx),
          pfxPasswordCifrado: cifrador.cifrarTexto(clave),
          vigenteDesde: cargado.vigenteDesde,
          vigenteHasta: cargado.vigenteHasta,
          activo: true,
        },
      });
    });
    return publico(creado);
  }

  async listarCertificados(emisorId: string): Promise<CertificadoPublico[]> {
    await this.obtener(emisorId);
    const filas = await this.prisma.cliente.certificado.findMany({
      where: { emisorId },
      orderBy: { createdAt: 'desc' },
    });
    return filas.map(publico);
  }

  /** PFX activo y su clave, para el portal del SII (que lee el PFX por su cuenta). Sólo en memoria. */
  async pfxActivo(emisorId: string): Promise<{ pfx: Buffer; clave: string }> {
    const fila = await this.prisma.cliente.certificado.findFirst({
      where: { emisorId, activo: true },
    });
    if (!fila) throw new NotFoundException(`El emisor ${emisorId} no tiene certificado activo`);
    const cifrador = this.cifrador.get();
    return {
      pfx: cifrador.descifrar(fila.pfxCifrado),
      clave: cifrador.descifrarTexto(fila.pfxPasswordCifrado),
    };
  }

  /** Certificado activo descifrado en memoria. Nunca se registra ni se devuelve por la API. */
  async certificadoActivo(emisorId: string): Promise<CertificadoCargado> {
    const fila = await this.prisma.cliente.certificado.findFirst({
      where: { emisorId, activo: true },
    });
    if (!fila) throw new NotFoundException(`El emisor ${emisorId} no tiene certificado activo`);
    const cifrador = this.cifrador.get();
    return cargarCertificado(
      cifrador.descifrar(fila.pfxCifrado),
      cifrador.descifrarTexto(fila.pfxPasswordCifrado),
    );
  }
}

function publico(c: Certificado): CertificadoPublico {
  return {
    id: c.id,
    rutTitular: c.rutTitular,
    nombreTitular: repararUtf8(c.nombreTitular),
    vigenteDesde: c.vigenteDesde,
    vigenteHasta: c.vigenteHasta,
    activo: c.activo,
  };
}

/**
 * La biblioteca entrega el CN del PFX decodificado como latin1 ("JosÃ©" en vez de "José").
 * Si el texto es UTF-8 leído como latin1, se recupera; si no, queda igual.
 */
export function repararUtf8(texto: string): string {
  if (!/[Â-ô][-¿]/.test(texto)) return texto;
  const reparado = Buffer.from(texto, 'latin1').toString('utf8');
  return reparado.includes('�') ? texto : reparado;
}

/**
 * Certificación y producción nunca comparten base: una instalación de certificación sólo tiene
 * emisores de certificación y una de producción, de producción. Sólo `dev` admite ambos.
 */
export function verificarAmbiente(
  ambiente: 'certificacion' | 'produccion',
  instalacion = cargarConfig().AMBIENTE,
): void {
  if (instalacion !== 'dev' && ambiente !== instalacion) {
    throw new BadRequestException({
      error: {
        code: 'AMBIENTE_INSTALACION',
        message: `Esta instalación es de ${instalacion}: no admite un emisor de ${ambiente}`,
      },
    });
  }
}
