import {
  TIPOS_CON_REFERENCIA_OBLIGATORIA,
  limpiarGtin,
  tipoGtin,
  validarGtin,
  validarRut,
} from '@emite-dte/shared';
import { esFechaSii } from './fecha';
import type { DocumentoDte, ItemDte } from './tipos';
import { calcularTotales, type ResultadoTotales } from './totales';
import { construirTransporteSii, validarTransporte } from './transporte';

export class DocumentoInvalidoError extends Error {
  constructor(public readonly errores: string[]) {
    super(`Documento inválido: ${errores.join('; ')}`);
    this.name = 'DocumentoInvalidoError';
  }
}

const MAX_LINEAS = 60;
const MAX_NOMBRE_ITEM = 80;
const MAX_DESCRIPCION_ITEM = 1000;

/** Valida las reglas de negocio y de esquema que se pueden comprobar sin el SII. */
export function validarDocumento(doc: DocumentoDte): string[] {
  const errores: string[] = [];
  if (!validarRut(doc.emisor.rut)) errores.push('RUT del emisor inválido');
  if (!validarRut(doc.receptor.rut)) errores.push('RUT del receptor inválido');
  if (!doc.emisor.razonSocial) errores.push('Falta la razón social del emisor');
  if (!doc.receptor.razonSocial) errores.push('Falta la razón social del receptor');
  if (!Number.isInteger(doc.folio) || doc.folio <= 0) errores.push('Folio inválido');
  if (!esFechaSii(doc.fechaEmision)) errores.push('Fecha de emisión inválida (AAAA-MM-DD)');
  if (doc.fechaVencimiento !== undefined && !esFechaSii(doc.fechaVencimiento)) {
    errores.push('Fecha de vencimiento inválida (AAAA-MM-DD)');
  }
  if (doc.items.length === 0) errores.push('El documento no tiene líneas');
  if (doc.items.length > MAX_LINEAS) errores.push(`Más de ${MAX_LINEAS} líneas`);
  doc.items.forEach((item, i) => {
    const n = i + 1;
    if (!item.nombre) errores.push(`Línea ${n}: falta el nombre`);
    if (item.nombre.length > MAX_NOMBRE_ITEM)
      errores.push(`Línea ${n}: nombre de más de ${MAX_NOMBRE_ITEM} caracteres`);
    if ((item.descripcion?.length ?? 0) > MAX_DESCRIPCION_ITEM) {
      errores.push(`Línea ${n}: descripción de más de ${MAX_DESCRIPCION_ITEM} caracteres`);
    }
    if (!(item.cantidad > 0)) errores.push(`Línea ${n}: cantidad debe ser mayor que 0`);
    if (!(item.precioUnitario >= 0)) errores.push(`Línea ${n}: precio unitario inválido`);
  });
  if (TIPOS_CON_REFERENCIA_OBLIGATORIA.includes(doc.tipo) && !doc.referencias?.length) {
    errores.push(`El tipo ${doc.tipo} exige al menos una referencia`);
  }
  if (doc.tipo === 52 && !doc.guia?.indTraslado) {
    errores.push('La guía de despacho exige el indicador de traslado (guia.indTraslado)');
  }
  errores.push(...validarTransporte(doc));
  doc.referencias?.forEach((ref, i) => {
    if (!esFechaSii(ref.fecha)) errores.push(`Referencia ${i + 1}: fecha inválida`);
    if (!ref.tipoDocumento) errores.push(`Referencia ${i + 1}: falta el tipo de documento`);
    if (String(ref.tipoDocumento).length > 3) {
      errores.push(`Referencia ${i + 1}: tipo de documento de más de 3 caracteres`);
    }
  });
  return errores;
}

/**
 * Traduce el documento de negocio al formato estructurado del SII (los mismos nombres de los
 * tags del XML), que es lo que la librería convierte en XML. Sin firmas ni llaves.
 */
export function construirDatosSii(doc: DocumentoDte): {
  datos: Record<string, unknown>;
  calculo: ResultadoTotales;
} {
  const errores = validarDocumento(doc);
  if (errores.length > 0) throw new DocumentoInvalidoError(errores);

  const calculo = calcularTotales(doc.items, {
    descuentoGlobalPorcentaje: doc.descuentoGlobalPorcentaje,
  });
  const esExentoCompleto = calculo.totales.neto === 0 && calculo.totales.exento > 0;

  const IdDoc: Record<string, unknown> = {
    TipoDTE: doc.tipo,
    Folio: doc.folio,
    FchEmis: doc.fechaEmision,
  };
  if (doc.guia?.tipoDespacho !== undefined) IdDoc.TipoDespacho = doc.guia.tipoDespacho;
  if (doc.guia?.indTraslado !== undefined) IdDoc.IndTraslado = doc.guia.indTraslado;
  if (doc.formaPago !== undefined) IdDoc.FmaPago = doc.formaPago;
  if (doc.fechaVencimiento !== undefined) IdDoc.FchVenc = doc.fechaVencimiento;

  const Emisor: Record<string, unknown> = {
    RUTEmisor: doc.emisor.rut,
    RznSoc: doc.emisor.razonSocial,
    GiroEmis: doc.emisor.giro,
    ...(doc.emisor.telefono ? { Telefono: doc.emisor.telefono } : {}),
    ...(doc.emisor.correo ? { CorreoEmisor: doc.emisor.correo } : {}),
    Acteco: doc.emisor.actecos[0],
    DirOrigen: doc.emisor.direccion,
    CmnaOrigen: doc.emisor.comuna,
    CiudadOrigen: doc.emisor.ciudad,
  };

  const Receptor: Record<string, unknown> = {
    RUTRecep: doc.receptor.rut,
    RznSocRecep: doc.receptor.razonSocial,
    ...(doc.receptor.giro ? { GiroRecep: doc.receptor.giro } : {}),
    ...(doc.receptor.contacto ? { Contacto: doc.receptor.contacto } : {}),
    ...(doc.receptor.correo ? { CorreoRecep: doc.receptor.correo } : {}),
    DirRecep: doc.receptor.direccion ?? '',
    CmnaRecep: doc.receptor.comuna ?? '',
    ...(doc.receptor.ciudad ? { CiudadRecep: doc.receptor.ciudad } : {}),
  };

  // Orden del XSD: MntNeto, MntExe, TasaIVA, IVA, MntTotal. Sólo lo que aplica.
  const Totales: Record<string, unknown> = {};
  if (!esExentoCompleto) Totales.MntNeto = calculo.totales.neto;
  if (calculo.totales.exento > 0) Totales.MntExe = calculo.totales.exento;
  if (!esExentoCompleto) {
    Totales.TasaIVA = 19;
    Totales.IVA = calculo.totales.iva;
  }
  Totales.MntTotal = calculo.totales.total;

  const Detalle = doc.items.map((item, i) => {
    const linea = calculo.lineas[i]!;
    return {
      NroLinDet: linea.nroLinea,
      ...codigosItem(item),
      ...(linea.exento ? { IndExe: 1 } : {}),
      NmbItem: item.nombre,
      ...(item.descripcion ? { DscItem: item.descripcion } : {}),
      QtyItem: item.cantidad,
      ...(item.unidad ? { UnmdItem: item.unidad } : {}),
      PrcItem: item.precioUnitario,
      ...(item.descuentoPorcentaje !== undefined ? { DescuentoPct: item.descuentoPorcentaje } : {}),
      ...(linea.descuentoMonto > 0 ? { DescuentoMonto: linea.descuentoMonto } : {}),
      MontoItem: linea.monto,
    };
  });

  // Orden del XSD: IdDoc, Emisor, Receptor, Transporte, Totales.
  const Transporte = construirTransporteSii(doc);
  const datos: Record<string, unknown> = {
    Encabezado: { IdDoc, Emisor, Receptor, ...(Transporte ? { Transporte } : {}), Totales },
    Detalle,
  };

  if (doc.descuentoGlobalPorcentaje) {
    datos.DscRcgGlobal = [
      {
        NroLinDR: 1,
        TpoMov: 'D',
        GlosaDR: 'Descuento global',
        TpoValor: '%',
        ValorDR: doc.descuentoGlobalPorcentaje,
      },
    ];
  }

  if (doc.referencias?.length) {
    datos.Referencia = doc.referencias.map((ref, i) => ({
      NroLinRef: i + 1,
      TpoDocRef: ref.tipoDocumento,
      FolioRef: ref.folio,
      FchRef: ref.fecha,
      ...(ref.codigo !== undefined ? { CodRef: ref.codigo } : {}),
      ...(ref.razon ? { RazonRef: ref.razon } : {}),
    }));
  }

  return { datos, calculo };
}

/**
 * CdgItem de una línea (hasta 5 en el XSD): el código interno (INT1) y, si el producto lo tiene, su
 * código de barras con el tipo según el largo (EAN13, EAN8, UPC, DUN14). Sin ninguno, no va.
 */
function codigosItem(item: ItemDte): { CdgItem?: CdgItem | CdgItem[] } {
  const codigos = [
    ...(item.codigo ? [{ TpoCodigo: 'INT1', VlrCodigo: item.codigo }] : []),
    ...(item.codigoBarras && validarGtin(item.codigoBarras)
      ? [{ TpoCodigo: tipoGtin(item.codigoBarras), VlrCodigo: limpiarGtin(item.codigoBarras) }]
      : []),
  ];
  // Uno solo va como objeto, igual que antes de los códigos de barras: el XML no cambia.
  if (codigos.length === 0) return {};
  return { CdgItem: codigos.length === 1 ? codigos[0]! : codigos };
}

interface CdgItem {
  TpoCodigo: string;
  VlrCodigo: string;
}
