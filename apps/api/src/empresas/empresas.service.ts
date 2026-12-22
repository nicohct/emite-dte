import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  Empresa,
  EmpresaContacto,
  EmpresaCorreo,
  EmpresaDireccion,
  OrigenCorreo,
  Prisma,
} from '@emite-dte/database';
import type { Receptor } from '@emite-dte/dte-core';
import { TIPOS_BOLETA, formatearRut, validarRut, type TipoDte } from '@emite-dte/shared';
import { z } from 'zod';
import { exigirEmisor } from '../auth/contexto';
import { PrismaService } from '../comun/comun.module';
import { auditar } from '../comun/auditoria';
import {
  booleanoCsv,
  columna,
  decodificarCsv,
  escribirCsv,
  leerCsv,
  normalizarEncabezado,
} from '../comun/csv';
import { argsPagina, pagina, type Pagina, type Paginacion } from '../comun/paginacion';
import {
  esquemaEmpresa,
  esquemaEmpresaParcial,
  type DatosEmpresa,
  type DatosEmpresaParcial,
  type DatosImportacion,
  type esquemaFiltroEmpresas,
} from './empresas.schemas';

type Tx = Prisma.TransactionClient;
type DireccionEntrada = DatosEmpresa['direcciones'][number];
type ContactoEntrada = DatosEmpresa['contactos'][number];
type CorreoEntrada = NonNullable<DatosEmpresa['correosDte']>[number];

type EmpresaBase = Empresa & {
  direcciones: EmpresaDireccion[];
  contactos: EmpresaContacto[];
  correosDte: EmpresaCorreo[];
};

/** Con `emailDte`: el primer correo DTE activo (compatibilidad con integraciones de un solo correo). */
export type EmpresaCompleta = EmpresaBase & { emailDte: string | null };

/** Cómo se agrega el correo de `emailDte` (el atajo de un solo correo de API, CSV e importaciones). */
interface OpcionesCorreo {
  origen: OrigenCorreo;
  /** Estado del correo si es nuevo. */
  activo?: boolean;
  /** Si ya existe desactivado, se reactiva (una petición explícita del usuario sí; una importación no). */
  reactivar?: boolean;
}

const CORREO_MANUAL: OpcionesCorreo = { origen: 'manual', activo: true, reactivar: true };

function completa(e: EmpresaBase): EmpresaCompleta {
  return { ...e, emailDte: e.correosDte.find((c) => c.activo)?.email ?? null };
}

/** Correos DTE activos, en el orden en que se registraron: a todos se les envían los documentos. */
export function correosActivos(empresa: { correosDte: EmpresaCorreo[] }): string[] {
  return empresa.correosDte.filter((c) => c.activo).map((c) => c.email);
}

export interface ResultadoImportacion {
  filas: number;
  creadas: number;
  actualizadas: number;
  /** Sólo productos: filas absorbidas por `fusionar_en`. */
  fusionadas?: number;
  errores: Array<{ fila: number; mensaje: string }>;
  simulado: boolean;
}

/** Receptor tal como viene en POST /dtes: completo (inline) o sólo el RUT del catálogo. */
export type EntradaReceptor =
  | (Receptor & { direccionId?: undefined })
  | { rut: string; direccionId?: string; contacto?: string; razonSocial?: undefined };

export interface ReceptorResuelto {
  empresa: EmpresaCompleta;
  snapshot: Receptor;
}

const INCLUIR = {
  direcciones: { orderBy: [{ esPrincipal: 'desc' as const }, { id: 'asc' as const }] },
  contactos: { orderBy: { nombre: 'asc' as const } },
  correosDte: { orderBy: [{ activo: 'desc' as const }, { createdAt: 'asc' as const }] },
};

@Injectable()
export class EmpresasService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(
    filtro: z.infer<typeof esquemaFiltroEmpresas>,
    paginacion: Paginacion,
  ): Promise<Pagina<EmpresaCompleta>> {
    const where = this.condicion(filtro);
    if (filtro.orden === 'frecuentes')
      return this.listarFrecuentes(filtro.emisorId, where, paginacion);
    const direccion: Prisma.SortOrder = filtro.direccion;
    const columnas: Record<
      Exclude<typeof filtro.orden, 'frecuentes'>,
      Prisma.EmpresaOrderByWithRelationInput
    > = {
      razon_social: { razonSocial: direccion },
      rut: { rut: direccion },
      reciente: { updatedAt: direccion === 'asc' ? 'desc' : 'asc' },
    };
    const filas = await this.prisma.cliente.empresa.findMany({
      where,
      include: INCLUIR,
      orderBy: [columnas[filtro.orden], { id: 'asc' }],
      ...argsPagina(paginacion),
    });
    return pagina(filas.map(completa), paginacion);
  }

  /**
   * Empresas del filtro en CSV (`;`, UTF-8 con BOM) con las mismas columnas que acepta la
   * importación, así sirve para depurar en una planilla y volver a subir. Dirección y contacto: los
   * principales; correos DTE activos separados por coma.
   */
  async exportarCsv(filtro: z.infer<typeof esquemaFiltroEmpresas>): Promise<Buffer> {
    exigirEmisor(filtro.emisorId);
    const filas = await this.prisma.cliente.empresa.findMany({
      where: this.condicion(filtro),
      include: INCLUIR,
      orderBy: [{ razonSocial: 'asc' }, { id: 'asc' }],
      take: 20_000,
    });
    const cabecera = [
      'rut',
      'id_extranjero',
      'razon_social',
      'giro',
      'direccion',
      'comuna',
      'ciudad',
      'email_dte',
      'tipo_cliente',
      'codigo_pais',
      'condicion_pago',
      'dias_credito',
      'es_cliente',
      'es_proveedor',
      'contacto',
      'contacto_email',
      'contacto_telefono',
      'activo',
    ];
    return escribirCsv(
      cabecera,
      filas.map((e) => {
        const dir = e.direcciones[0];
        const contacto = e.contactos[0];
        return [
          e.rut ?? '',
          e.idExtranjero ?? '',
          e.razonSocial,
          e.giro ?? '',
          dir?.direccion ?? '',
          dir?.comuna ?? '',
          dir?.ciudad ?? '',
          correosActivos(e).join(','),
          e.tipoCliente,
          e.codigoPais,
          e.condicionPago,
          String(e.diasCredito),
          e.esCliente ? 'si' : 'no',
          e.esProveedor ? 'si' : 'no',
          contacto?.nombre ?? '',
          contacto?.email ?? '',
          contacto?.telefono ?? '',
          e.activo ? 'si' : 'no',
        ];
      }),
    );
  }

  private condicion(filtro: z.infer<typeof esquemaFiltroEmpresas>): Prisma.EmpresaWhereInput {
    // "76.000.000-K" o "7600": se busca por el cuerpo del RUT (sin dígito verificador si viene).
    const limpio = filtro.q?.replace(/[^0-9kK]/g, '') ?? '';
    const rutBuscado = /[-kK]/.test(filtro.q ?? '') ? limpio.slice(0, -1) : limpio;
    return {
      emisorId: filtro.emisorId,
      ...(filtro.rut ? { rut: formatearRut(filtro.rut) } : {}),
      ...(filtro.es_cliente ? { esCliente: filtro.es_cliente === 'true' } : {}),
      ...(filtro.es_proveedor ? { esProveedor: filtro.es_proveedor === 'true' } : {}),
      ...(filtro.activo !== 'todos' ? { activo: filtro.activo === 'true' } : {}),
      ...(filtro.q
        ? {
            OR: [
              { razonSocial: { contains: filtro.q, mode: 'insensitive' } },
              ...(/^\d{3,}$/.test(rutBuscado) ? [{ rut: { contains: rutBuscado } }] : []),
            ],
          }
        : {}),
    };
  }

  /**
   * Las empresas a quienes más documentos válidos se les emitió en los últimos 12 meses, de más a
   * menos, completadas con el resto por razón social hasta `limit`. Una sola página.
   */
  private async listarFrecuentes(
    emisorId: string,
    where: Prisma.EmpresaWhereInput,
    paginacion: Paginacion,
  ): Promise<Pagina<EmpresaCompleta>> {
    const desde = new Date();
    desde.setFullYear(desde.getFullYear() - 1);
    const conteos = await this.prisma.cliente.dte.groupBy({
      by: ['receptorId'],
      where: {
        emisorId,
        receptorId: { not: null },
        fechaEmision: { gte: desde },
        estado: { notIn: ['borrador', 'descartado', 'rechazado', 'folio_anulado', 'anulado'] },
      },
      _count: { _all: true },
      orderBy: { _count: { receptorId: 'desc' } },
      take: 100,
    });
    const rango = new Map(conteos.map((c, i) => [c.receptorId as string, i]));
    const frecuentes = (
      await this.prisma.cliente.empresa.findMany({
        where: { AND: [where, { id: { in: [...rango.keys()] } }] },
        include: INCLUIR,
      })
    )
      .sort((a, b) => rango.get(a.id)! - rango.get(b.id)!)
      .slice(0, paginacion.limit);
    const resto =
      frecuentes.length < paginacion.limit
        ? await this.prisma.cliente.empresa.findMany({
            where: { AND: [where, { id: { notIn: frecuentes.map((e) => e.id) } }] },
            include: INCLUIR,
            orderBy: [{ razonSocial: 'asc' }, { id: 'asc' }],
            take: paginacion.limit - frecuentes.length,
          })
        : [];
    return { data: [...frecuentes, ...resto].map(completa), next_cursor: null };
  }

  async obtener(id: string): Promise<EmpresaCompleta> {
    const empresa = await this.prisma.cliente.empresa.findUnique({
      where: { id },
      include: INCLUIR,
    });
    if (!empresa) throw new NotFoundException(`Empresa ${id} no existe`);
    exigirEmisor(empresa.emisorId);
    return completa(empresa);
  }

  async porRut(emisorId: string, rut: string): Promise<EmpresaCompleta> {
    const empresa = await this.buscarPorRut(this.prisma.cliente, emisorId, rut);
    if (!empresa) {
      throw new NotFoundException({
        error: { code: 'EMPRESA_NO_EXISTE', message: `No hay una empresa con RUT ${rut}` },
      });
    }
    return empresa;
  }

  async crear(datos: DatosEmpresa): Promise<EmpresaCompleta> {
    return this.prisma.cliente.$transaction((tx) => this.crearEn(tx, datos));
  }

  async actualizar(id: string, datos: DatosEmpresaParcial): Promise<EmpresaCompleta> {
    await this.obtener(id);
    return this.prisma.cliente.$transaction((tx) => this.actualizarEn(tx, id, datos));
  }

  /**
   * Importa clientes y proveedores desde CSV. Crea los RUT nuevos y actualiza los existentes con
   * las columnas que traen valor. Cada fila se valida por separado: una fila mala no detiene las demás.
   */
  async importarCsv(datos: DatosImportacion): Promise<ResultadoImportacion> {
    const csv = leerCsv(decodificarCsv(Buffer.from(datos.csvBase64, 'base64')));
    if (!csv.encabezados.includes('rut')) {
      throw new BadRequestException({
        error: { code: 'CSV_SIN_RUT', message: 'El CSV debe tener una columna "rut"' },
      });
    }
    const resultado: ResultadoImportacion = {
      filas: csv.filas.length,
      creadas: 0,
      actualizadas: 0,
      errores: [],
      simulado: datos.simular,
    };
    const vistos = new Set<string>();
    for (const fila of csv.filas) {
      try {
        const v = fila.valores;
        const rut = columna(v, 'rut') ?? '';
        if (!validarRut(rut)) throw new Error(`RUT inválido: "${rut}"`);
        const rutCanonico = formatearRut(rut);
        if (vistos.has(rutCanonico)) throw new Error(`RUT ${rutCanonico} repetido en el archivo`);
        vistos.add(rutCanonico);

        const crudo = camposDesdeCsv(v);
        const direccion = columna(v, 'direccion', 'direccion_principal');
        const comuna = columna(v, 'comuna');
        const ciudad = columna(v, 'ciudad');
        const contacto = columna(v, 'contacto', 'contacto_nombre', 'nombre_contacto');
        const contactoDatos = contacto
          ? {
              nombre: contacto,
              email: columna(v, 'contacto_email', 'email_contacto', 'correo_contacto'),
              telefono: columna(v, 'telefono', 'contacto_telefono', 'fono'),
              cargo: columna(v, 'cargo', 'contacto_cargo'),
            }
          : undefined;

        await this.prisma.cliente.$transaction(async (tx) => {
          const existente = await this.buscarPorRut(tx, datos.emisorId, rutCanonico);
          if (!existente) {
            const nueva = validarCon(esquemaEmpresa, {
              emisorId: datos.emisorId,
              rut: rutCanonico,
              ...crudo,
              direcciones: direccion
                ? [{ direccion, comuna: comuna ?? '', ciudad, esPrincipal: true }]
                : [],
              contactos: contactoDatos ? [contactoDatos] : [],
            });
            if (!datos.simular) await this.crearEn(tx, nueva, 'importar', CORREO_CSV);
            resultado.creadas += 1;
            return;
          }
          const cambios = validarCon(esquemaEmpresaParcial, crudo);
          if (direccion) {
            const principal = existente.direcciones.find((d) => d.esPrincipal);
            const nuevaDir = {
              direccion,
              comuna: comuna ?? principal?.comuna ?? '',
              ciudad: ciudad ?? principal?.ciudad ?? undefined,
              esPrincipal: true,
            };
            cambios.direcciones = validarCon(esquemaEmpresaParcial, {
              direcciones: [
                ...(principal ? [{ ...nuevaDir, id: principal.id }] : [nuevaDir]),
                ...existente.direcciones.filter((d) => d !== principal).map(direccionEntrada),
              ],
            }).direcciones;
          }
          if (
            contactoDatos &&
            !existente.contactos.some(
              (c) => normalizarEncabezado(c.nombre) === normalizarEncabezado(contactoDatos.nombre),
            )
          ) {
            cambios.contactos = validarCon(esquemaEmpresaParcial, {
              contactos: [...existente.contactos.map(contactoEntrada), contactoDatos],
            }).contactos;
          }
          if (!datos.simular) {
            await this.actualizarEn(tx, existente.id, cambios, 'importar', CORREO_CSV);
          }
          resultado.actualizadas += 1;
        });
      } catch (error) {
        resultado.errores.push({ fila: fila.numero, mensaje: mensajeDe(error) });
      }
    }
    return resultado;
  }

  /**
   * Resuelve el receptor de un DTE. Por RUT: se busca en el catálogo y se toma la dirección
   * principal (o `direccionId`). Completo: se crea la empresa si no existe o se actualizan sus
   * datos y dirección principal. Devuelve el snapshot que queda guardado en el documento.
   */
  async receptorParaDte(
    emisorId: string,
    entrada: EntradaReceptor,
    tipoDte: TipoDte,
  ): Promise<ReceptorResuelto> {
    let resuelto: ReceptorResuelto;
    if (entrada.razonSocial === undefined) {
      const empresa = await this.porRut(emisorId, entrada.rut).catch(() => {
        throw new BadRequestException({
          error: {
            code: 'RECEPTOR_NO_EXISTE',
            message: `El RUT ${entrada.rut} no está en el catálogo de empresas; envíe el receptor completo o créelo en /empresas`,
          },
        });
      });
      if (!empresa.activo) {
        throw new BadRequestException({
          error: { code: 'RECEPTOR_INACTIVO', message: `La empresa ${empresa.rut} está inactiva` },
        });
      }
      const direccion = entrada.direccionId
        ? empresa.direcciones.find((d) => d.id === entrada.direccionId)
        : empresa.direcciones[0];
      if (entrada.direccionId && !direccion) {
        throw new BadRequestException({
          error: {
            code: 'DIRECCION_NO_EXISTE',
            message: 'La dirección no pertenece a la empresa',
          },
        });
      }
      resuelto = { empresa, snapshot: snapshotDesdeEmpresa(empresa, direccion, entrada.contacto) };
    } else {
      const receptor: Receptor = { ...entrada, rut: formatearRut(entrada.rut) };
      const empresa = await this.prisma.cliente.$transaction((tx) =>
        this.sincronizarDesdeReceptor(tx, emisorId, receptor),
      );
      resuelto = { empresa, snapshot: receptor };
    }

    if (!TIPOS_BOLETA.includes(tipoDte)) {
      const faltan = (['giro', 'direccion', 'comuna'] as const).filter(
        (c) => !resuelto.snapshot[c],
      );
      if (faltan.length > 0) {
        throw new BadRequestException({
          error: {
            code: 'RECEPTOR_INCOMPLETO',
            message: `Al receptor ${resuelto.snapshot.rut} le falta: ${faltan.join(', ')}`,
            details: faltan,
          },
        });
      }
    }
    return resuelto;
  }

  /**
   * Catálogo desde el historial importado (ADR-016). Un RUT nuevo se crea. Uno existente se
   * actualiza (razón social, giro, correo, dirección principal) sólo si el documento es el más
   * reciente de ese cliente: importar facturas antiguas no pisa datos nuevos. Si no lo es, sólo
   * completa lo que falte. Con `simular` no escribe; `tx` es la transacción del documento.
   */
  async sincronizarDesdeHistorial(
    tx: Tx,
    emisorId: string,
    receptor: Receptor,
    fechaDocumento: Date,
    simular: boolean,
  ): Promise<{
    empresa: EmpresaCompleta | null;
    accion: 'creada' | 'actualizada' | 'sin_cambios';
  }> {
    const correo = z.string().email().max(80).safeParse(receptor.correo).success
      ? receptor.correo
      : undefined;
    const direccion =
      receptor.direccion && receptor.comuna
        ? {
            direccion: receptor.direccion.slice(0, 70),
            comuna: receptor.comuna.slice(0, 20),
            ciudad: receptor.ciudad?.slice(0, 20),
            esPrincipal: true,
          }
        : undefined;
    const existente = await this.buscarPorRut(tx, emisorId, receptor.rut);
    if (!existente) {
      if (simular) return { empresa: null, accion: 'creada' };
      const empresa = await this.crearEn(
        tx,
        {
          emisorId,
          rut: formatearRut(receptor.rut),
          razonSocial: receptor.razonSocial.slice(0, 100),
          giro: receptor.giro?.slice(0, 80),
          emailDte: correo,
          esCliente: true,
          esProveedor: false,
          tipoCliente: 'empresa',
          codigoPais: 'CL',
          condicionPago: 'contado',
          diasCredito: 0,
          activo: true,
          direcciones: direccion ? [direccion] : [],
          contactos: receptor.contacto ? [{ nombre: receptor.contacto.slice(0, 80) }] : [],
        },
        'importar',
        { origen: 'importacion', activo: true },
      );
      return { empresa, accion: 'creada' };
    }

    const posterior = await tx.dte.findFirst({
      where: { receptorId: existente.id, fechaEmision: { gt: fechaDocumento } },
      select: { id: true },
    });
    const masReciente = posterior === null;
    const principal = existente.direcciones.find((d) => d.esPrincipal);
    const cambios: DatosEmpresaParcial = {};
    if (masReciente) {
      if (receptor.razonSocial && receptor.razonSocial !== existente.razonSocial) {
        cambios.razonSocial = receptor.razonSocial.slice(0, 100);
      }
      if (receptor.giro && receptor.giro !== existente.giro)
        cambios.giro = receptor.giro.slice(0, 80);
    } else if (receptor.giro && !existente.giro) {
      cambios.giro = receptor.giro.slice(0, 80);
    }
    // El correo de un documento nunca reemplaza a otro: se agrega. Activo si el documento es el más
    // reciente de ese cliente (o si el cliente no tiene ninguno activo); si no, queda registrado
    // pero desactivado, para no volver a mandar a una casilla que el cliente ya cambió.
    const correoNuevo =
      correo && !existente.correosDte.some((c) => c.email === correo.toLowerCase());
    if (correoNuevo) cambios.emailDte = correo;
    const opcionesCorreo: OpcionesCorreo = {
      origen: 'importacion',
      activo: masReciente || correosActivos(existente).length === 0,
      reactivar: false,
    };
    const otraDireccion =
      direccion &&
      (principal?.direccion !== direccion.direccion ||
        principal.comuna !== direccion.comuna ||
        (principal.ciudad || undefined) !== direccion.ciudad);
    if (direccion && (principal ? masReciente && otraDireccion : true)) {
      cambios.direcciones = [
        principal ? { ...direccion, id: principal.id } : direccion,
        ...existente.direcciones.filter((d) => d !== principal).map(direccionEntrada),
      ];
    }
    if (Object.keys(cambios).length === 0) return { empresa: existente, accion: 'sin_cambios' };
    if (simular) return { empresa: existente, accion: 'actualizada' };
    return {
      empresa: await this.actualizarEn(tx, existente.id, cambios, 'importar', opcionesCorreo),
      accion: 'actualizada',
    };
  }

  private async sincronizarDesdeReceptor(
    tx: Tx,
    emisorId: string,
    r: Receptor,
  ): Promise<EmpresaCompleta> {
    const existente = await this.buscarPorRut(tx, emisorId, r.rut);
    const direccion =
      r.direccion && r.comuna
        ? { direccion: r.direccion, comuna: r.comuna, ciudad: r.ciudad, esPrincipal: true }
        : undefined;
    if (!existente) {
      return this.crearEn(
        tx,
        {
          emisorId,
          rut: r.rut,
          razonSocial: r.razonSocial,
          giro: r.giro,
          emailDte: r.correo,
          esCliente: true,
          esProveedor: false,
          tipoCliente: 'empresa',
          codigoPais: 'CL',
          condicionPago: 'contado',
          diasCredito: 0,
          activo: true,
          direcciones: direccion ? [direccion] : [],
          contactos: r.contacto ? [{ nombre: r.contacto }] : [],
        },
        'crear',
        CORREO_DOCUMENTO,
      );
    }
    const cambios: DatosEmpresaParcial = {};
    if (r.razonSocial !== existente.razonSocial) cambios.razonSocial = r.razonSocial;
    if (r.giro && r.giro !== existente.giro) cambios.giro = r.giro;
    // Un correo nuevo se agrega a los del cliente; los anteriores siguen activos.
    if (r.correo && !existente.correosDte.some((c) => c.email === r.correo!.toLowerCase())) {
      cambios.emailDte = r.correo;
    }
    const principal = existente.direcciones.find((d) => d.esPrincipal);
    if (
      direccion &&
      (principal?.direccion !== direccion.direccion ||
        principal.comuna !== direccion.comuna ||
        (principal.ciudad || undefined) !== direccion.ciudad)
    ) {
      cambios.direcciones = [
        principal ? { ...direccion, id: principal.id } : direccion,
        ...existente.direcciones.filter((d) => d !== principal).map(direccionEntrada),
      ];
    }
    if (Object.keys(cambios).length === 0) return existente;
    return this.actualizarEn(tx, existente.id, cambios, 'actualizar', CORREO_DOCUMENTO);
  }

  private buscarPorRut(
    cliente: Tx,
    emisorId: string,
    rut: string,
  ): Promise<EmpresaCompleta | null> {
    if (!validarRut(rut)) return Promise.resolve(null);
    return cliente.empresa
      .findUnique({
        where: { emisorId_rut: { emisorId, rut: formatearRut(rut) } },
        include: INCLUIR,
      })
      .then((e) => (e ? completa(e) : null));
  }

  private async crearEn(
    tx: Tx,
    datos: DatosEmpresa,
    accion: 'crear' | 'importar' = 'crear',
    opcionesCorreo: OpcionesCorreo = CORREO_MANUAL,
  ): Promise<EmpresaCompleta> {
    exigirIdentificacion(datos);
    const duplicada = datos.rut ? await this.buscarPorRut(tx, datos.emisorId, datos.rut) : null;
    if (duplicada) {
      throw new ConflictException({
        error: {
          code: 'EMPRESA_DUPLICADA',
          message: `Ya existe una empresa con RUT ${datos.rut}`,
          details: [duplicada.id],
        },
      });
    }
    const { direcciones, contactos, correosDte, emailDte, ...campos } = datos;
    const creada = await tx.empresa.create({ data: campos });
    await this.guardarHijos(tx, creada.id, direcciones, contactos);
    await this.guardarCorreos(tx, creada.id, correosDte, emailDte, opcionesCorreo);
    const nueva = completa(
      await tx.empresa.findUniqueOrThrow({ where: { id: creada.id }, include: INCLUIR }),
    );
    await auditar(tx, 'empresas', creada.id, accion, null, nueva);
    return nueva;
  }

  private async actualizarEn(
    tx: Tx,
    id: string,
    datos: DatosEmpresaParcial,
    accion: 'actualizar' | 'importar' = 'actualizar',
    opcionesCorreo: OpcionesCorreo = CORREO_MANUAL,
  ): Promise<EmpresaCompleta> {
    const antes = completa(await tx.empresa.findUniqueOrThrow({ where: { id }, include: INCLUIR }));
    const { direcciones, contactos, correosDte, emailDte, ...campos } = datos;
    exigirIdentificacion({ ...antes, ...campos });
    if (Object.keys(campos).length > 0) await tx.empresa.update({ where: { id }, data: campos });
    await this.guardarHijos(tx, id, direcciones, contactos, antes);
    await this.guardarCorreos(tx, id, correosDte, emailDte, opcionesCorreo, antes);
    const despues = completa(
      await tx.empresa.findUniqueOrThrow({ where: { id }, include: INCLUIR }),
    );
    await auditar(tx, 'empresas', id, accion, antes, despues);
    return despues;
  }

  /**
   * Casilla de intercambio según el SII (ADR-017): se agrega activa, con origen `sii`, sin tocar los
   * demás correos. Si ya estaba, con cualquier origen, no se cambia: una desactivada a mano sigue así.
   */
  async agregarCasillaSii(empresaId: string, correo: string): Promise<'agregada' | 'ya_estaba'> {
    const email = correo.trim().toLowerCase();
    return this.prisma.cliente.$transaction(async (tx) => {
      const existente = await tx.empresaCorreo.findUnique({
        where: { empresaId_email: { empresaId, email } },
      });
      if (existente) return 'ya_estaba';
      await tx.empresaCorreo.create({ data: { empresaId, email, origen: 'sii', activo: true } });
      await auditar(tx, 'empresas', empresaId, 'actualizar', null, {
        correoDteAgregado: email,
        origen: 'sii',
      });
      return 'agregada';
    });
  }

  /**
   * Clientes cuya casilla se consulta en el SII: activos, empresas (no consumidor final) y con RUT
   * válido. Con `ids`, sólo esos.
   */
  async clientesParaCasillas(
    emisorId: string,
    ids?: string[],
  ): Promise<Array<{ id: string; rut: string; razonSocial: string }>> {
    const filas = await this.prisma.cliente.empresa.findMany({
      where: ids
        ? { emisorId, id: { in: ids } }
        : { emisorId, activo: true, esCliente: true, tipoCliente: 'empresa' },
      select: { id: true, rut: true, razonSocial: true },
      orderBy: { razonSocial: 'asc' },
    });
    return filas.flatMap((f) =>
      f.rut && validarRut(f.rut) && formatearRut(f.rut) !== '66666666-6'
        ? [{ ...f, rut: f.rut }]
        : [],
    );
  }

  /**
   * Correos DTE. `lista` (la ficha) reemplaza la lista: los que traen `id` se actualizan, los nuevos se
   * crean y los ausentes se eliminan. `asegurar` (el atajo `emailDte`) agrega un correo sin tocar los
   * demás: nunca reemplaza al anterior, que sigue activo hasta que alguien lo desactive.
   */
  private async guardarCorreos(
    tx: Tx,
    empresaId: string,
    lista: CorreoEntrada[] | undefined,
    asegurar: string | undefined,
    opciones: OpcionesCorreo,
    actual?: EmpresaCompleta,
  ): Promise<void> {
    if (lista) {
      const idsActuales = new Set(actual?.correosDte.map((c) => c.id));
      if (lista.some((c) => c.id && !idsActuales.has(c.id))) throw idAjeno('correo');
      const vistos = new Set<string>();
      const unicos = lista.filter((c) => !vistos.has(c.email) && vistos.add(c.email));
      const conservar = unicos.map((c) => c.id).filter(Boolean) as string[];
      await tx.empresaCorreo.deleteMany({ where: { empresaId, id: { notIn: conservar } } });
      for (const c of unicos) {
        if (c.id) {
          await tx.empresaCorreo.update({
            where: { id: c.id },
            data: { email: c.email, activo: c.activo },
          });
        } else {
          await tx.empresaCorreo.upsert({
            where: { empresaId_email: { empresaId, email: c.email } },
            update: { activo: c.activo },
            create: { empresaId, email: c.email, activo: c.activo, origen: c.origen ?? 'manual' },
          });
        }
      }
    }
    if (asegurar) {
      const email = asegurar.trim().toLowerCase();
      const existente = await tx.empresaCorreo.findUnique({
        where: { empresaId_email: { empresaId, email } },
      });
      if (!existente) {
        await tx.empresaCorreo.create({
          data: { empresaId, email, origen: opciones.origen, activo: opciones.activo ?? true },
        });
      } else if (!existente.activo && opciones.reactivar) {
        await tx.empresaCorreo.update({ where: { id: existente.id }, data: { activo: true } });
      }
    }
  }

  /** Reemplaza direcciones y contactos por la lista recibida; deja exactamente una dirección principal. */
  private async guardarHijos(
    tx: Tx,
    empresaId: string,
    direcciones: DireccionEntrada[] | undefined,
    contactos: ContactoEntrada[] | undefined,
    actual?: EmpresaCompleta,
  ): Promise<void> {
    if (direcciones) {
      const idsActuales = new Set(actual?.direcciones.map((d) => d.id));
      const ajenas = direcciones.filter((d) => d.id && !idsActuales.has(d.id));
      if (ajenas.length > 0) throw idAjeno('dirección');
      const principal = Math.max(
        0,
        direcciones.findIndex((d) => d.esPrincipal),
      );
      const conservar = new Set(direcciones.map((d) => d.id).filter(Boolean));
      await tx.empresaDireccion.deleteMany({
        where: { empresaId, id: { notIn: [...conservar] as string[] } },
      });
      for (const [i, d] of direcciones.entries()) {
        const data = {
          direccion: d.direccion,
          comuna: d.comuna,
          ciudad: d.ciudad ?? '',
          esPrincipal: i === principal,
        };
        if (d.id) await tx.empresaDireccion.update({ where: { id: d.id }, data });
        else await tx.empresaDireccion.create({ data: { ...data, empresaId } });
      }
    }
    if (contactos) {
      const idsActuales = new Set(actual?.contactos.map((c) => c.id));
      if (contactos.some((c) => c.id && !idsActuales.has(c.id))) throw idAjeno('contacto');
      const conservar = contactos.map((c) => c.id).filter(Boolean) as string[];
      await tx.empresaContacto.deleteMany({ where: { empresaId, id: { notIn: conservar } } });
      for (const c of contactos) {
        const data = {
          nombre: c.nombre,
          email: c.email ?? null,
          telefono: c.telefono ?? null,
          cargo: c.cargo ?? null,
        };
        if (c.id) await tx.empresaContacto.update({ where: { id: c.id }, data });
        else await tx.empresaContacto.create({ data: { ...data, empresaId } });
      }
    }
  }
}

/**
 * Sin RUT sólo un proveedor extranjero (ADR-026): no se le emiten DTE, así que no puede ser
 * cliente. Lleva su identificación tributaria del país de origen.
 */
function exigirIdentificacion(e: {
  rut?: string | null;
  codigoPais?: string;
  esCliente?: boolean;
  idExtranjero?: string | null;
}): void {
  if (e.rut) return;
  const motivo =
    (e.codigoPais ?? 'CL') === 'CL'
      ? 'Una empresa chilena necesita RUT'
      : e.esCliente !== false
        ? 'Sin RUT sólo puede ser proveedor: a un cliente se le emiten DTE'
        : !e.idExtranjero
          ? 'Un proveedor extranjero sin RUT necesita su identificación tributaria'
          : null;
  if (motivo) {
    throw new BadRequestException({ error: { code: 'EMPRESA_SIN_RUT', message: motivo } });
  }
}

/** Snapshot del receptor para el DTE desde el catálogo (largos del XSD). */
export function snapshotDesdeEmpresa(
  empresa: EmpresaCompleta,
  direccion: EmpresaDireccion | undefined,
  contacto?: string,
): Receptor {
  const quitarVacios = <T extends object>(o: T): T =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
  return quitarVacios({
    // Se llega por RUT (`porRut`): un proveedor extranjero sin RUT no es receptor de un DTE.
    rut: empresa.rut ?? '',
    razonSocial: empresa.razonSocial,
    giro: empresa.giro?.slice(0, 40),
    direccion: direccion?.direccion,
    comuna: direccion?.comuna,
    ciudad: direccion?.ciudad || undefined,
    contacto: contacto ?? empresa.contactos[0]?.nombre,
    // CorreoRecep admite uno: el primero activo. El envío va a todos los activos.
    correo: correosActivos(empresa)[0],
  });
}

const CORREO_CSV: OpcionesCorreo = { origen: 'csv', activo: true, reactivar: true };
const CORREO_DOCUMENTO: OpcionesCorreo = { origen: 'documento', activo: true, reactivar: false };

function camposDesdeCsv(v: Record<string, string>): Record<string, unknown> {
  const crudo: Record<string, unknown> = {};
  const asignar = (clave: string, valor: unknown) => {
    if (valor !== undefined) crudo[clave] = valor;
  };
  asignar('razonSocial', columna(v, 'razon_social', 'razon', 'nombre', 'cliente'));
  asignar('giro', columna(v, 'giro'));
  asignar(
    'emailDte',
    columna(v, 'email_dte', 'correo_dte', 'email', 'correo', 'email_intercambio'),
  );
  asignar('codigoPais', columna(v, 'codigo_pais', 'pais'));
  asignar('notas', columna(v, 'notas', 'observaciones'));
  asignar('esCliente', booleanoCsv(columna(v, 'es_cliente', 'cliente_si_no')));
  asignar('esProveedor', booleanoCsv(columna(v, 'es_proveedor', 'proveedor')));
  asignar('activo', booleanoCsv(columna(v, 'activo')));
  const tipo = columna(v, 'tipo_cliente');
  if (tipo) {
    const t = normalizarEncabezado(tipo);
    asignar('tipoCliente', t.startsWith('consumidor') ? 'consumidor_final' : t);
  }
  const condicion = columna(v, 'condicion_pago', 'forma_pago');
  if (condicion) asignar('condicionPago', normalizarEncabezado(condicion));
  const dias = columna(v, 'dias_credito', 'plazo', 'plazo_pago');
  if (dias) {
    const n = Number(dias.replace(/\D/g, ''));
    asignar('diasCredito', n);
    if (n > 0 && !condicion) asignar('condicionPago', 'credito');
  }
  return crudo;
}

function validarCon<S extends z.ZodTypeAny>(esquema: S, datos: unknown): z.output<S> {
  const r = esquema.safeParse(datos);
  if (!r.success) {
    throw new Error(
      r.error.issues.map((i) => `${i.path.join('.') || '(fila)'}: ${i.message}`).join('; '),
    );
  }
  return r.data as z.output<S>;
}

function direccionEntrada(d: EmpresaDireccion): DireccionEntrada {
  return {
    id: d.id,
    direccion: d.direccion,
    comuna: d.comuna,
    ciudad: d.ciudad || undefined,
    esPrincipal: d.esPrincipal,
  };
}

function contactoEntrada(c: EmpresaContacto): ContactoEntrada {
  return {
    id: c.id,
    nombre: c.nombre,
    email: c.email ?? undefined,
    telefono: c.telefono ?? undefined,
    cargo: c.cargo ?? undefined,
  };
}

function idAjeno(que: string): BadRequestException {
  return new BadRequestException({
    error: { code: 'ID_AJENO', message: `Hay un id de ${que} que no pertenece a la empresa` },
  });
}

function mensajeDe(error: unknown): string {
  if (error instanceof ConflictException || error instanceof BadRequestException) {
    const cuerpo = error.getResponse() as { error?: { message?: string } };
    return cuerpo.error?.message ?? error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
