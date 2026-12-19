import { formatearRut, validarRut } from '@emite-dte/shared';
import { esFechaSii } from './fecha';
import {
  MARCAS_SIN_DATO,
  type DatosTransporte,
  type DocumentoDte,
  type MarcaSinDato,
} from './tipos';

/**
 * Datos de transporte de la Res. Ex. SII N° 144 de 2026 (vigente desde el 1-11-2026, deja sin
 * efecto la Res. 154 de 2025) sobre el área <Transporte> del formato DTE 2.5 (2026-02).
 * Ver docs/02-investigacion-sii.md, sección «Traslado de bienes».
 */

/** Tipos que pueden amparar un traslado: facturas (33, 34) y guía de despacho (52). */
export const TIPOS_CON_TRANSPORTE = [33, 34, 52] as const;

const HORA = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export function esMarcaSinDato(valor: string | undefined): valor is MarcaSinDato {
  return valor !== undefined && (MARCAS_SIN_DATO as readonly string[]).includes(valor);
}

/**
 * La guía de despacho exige los datos del traslado salvo cuando el receptor retira los bienes
 * (TipoDespacho 1, resolutivo 15°). La factura que ampara el traslado los lleva si se informan,
 * pero el sistema no puede saber si ampara uno: no los exige.
 */
export function exigeTransporte(doc: Pick<DocumentoDte, 'tipo' | 'guia'>): boolean {
  return doc.tipo === 52 && doc.guia?.tipoDespacho !== 1;
}

/** Texto que el SII acepta: sin comillas tipográficas ni caracteres fuera de Latin-1. */
function textoSii(valor: string): string {
  return valor
    .replace(/[‘’´`]/g, '')
    .replace(/[“”"]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[^\x00-\xFF]/g, '')
    .trim();
}

const vacio = (v: string | undefined): boolean => v === undefined || v.trim() === '';

/** Errores de los datos de transporte; vacío si están bien o no aplican. */
export function validarTransporte(doc: DocumentoDte): string[] {
  const errores: string[] = [];
  const t = doc.transporte;
  const exige = exigeTransporte(doc);
  if (!t && !exige) return errores;
  if (t && !(TIPOS_CON_TRANSPORTE as readonly number[]).includes(doc.tipo)) {
    errores.push(`El tipo ${doc.tipo} no lleva datos de transporte (sólo 33, 34 y 52)`);
    return errores;
  }
  const d: DatosTransporte = t ?? {};

  if (exige) {
    const faltan: string[] = [];
    if (vacio(d.patente)) faltan.push('patente del vehículo');
    if (vacio(d.rutTransportista)) faltan.push('RUT del transportista');
    if (vacio(d.rutChofer)) faltan.push('RUT del chofer');
    if (vacio(d.nombreChofer)) faltan.push('nombre del chofer');
    if (vacio(d.fechaSalida)) faltan.push('fecha de salida');
    if (faltan.length > 0) {
      errores.push(
        `La guía con despacho del emisor exige ${faltan.join(', ')} ` +
          '(Res. Ex. SII 144/2026; si no se conoce, informe «Diferido» o «Sin Dato»)',
      );
    }
    if (vacio(d.direccionDestino ?? doc.receptor.direccion)) {
      errores.push('Falta la dirección de destino del traslado (o la del receptor)');
    }
    if (vacio(d.comunaDestino ?? doc.receptor.comuna)) {
      errores.push('Falta la comuna de destino del traslado (o la del receptor)');
    }
  }

  const largo = (valor: string | undefined, max: number, campo: string) => {
    if (valor !== undefined && textoSii(valor).length > max) {
      errores.push(`Transporte: ${campo} de más de ${max} caracteres`);
    }
  };
  largo(d.patente, 8, 'patente');
  largo(d.patenteCarro, 8, 'patente del carro');
  largo(d.nombreChofer, 30, 'nombre del chofer');
  largo(d.direccionDestino, 70, 'dirección de destino');
  largo(d.comunaDestino, 20, 'comuna de destino');
  largo(d.ciudadDestino, 20, 'ciudad de destino');

  const rut = (valor: string | undefined, campo: string) => {
    if (!vacio(valor) && !esMarcaSinDato(valor) && !validarRut(valor!)) {
      errores.push(`Transporte: ${campo} inválido`);
    }
  };
  rut(d.rutTransportista, 'RUT del transportista');
  rut(d.rutChofer, 'RUT del chofer');
  if (!vacio(d.rutChofer) && !esMarcaSinDato(d.rutChofer) && vacio(d.nombreChofer)) {
    errores.push('Transporte: con el RUT del chofer va también su nombre');
  }

  if (!vacio(d.fechaSalida) && !esMarcaSinDato(d.fechaSalida) && !esFechaSii(d.fechaSalida!)) {
    errores.push('Transporte: fecha de salida inválida (AAAA-MM-DD)');
  }
  if (!vacio(d.fechaLlegada) && !esFechaSii(d.fechaLlegada!)) {
    errores.push('Transporte: fecha de llegada inválida (AAAA-MM-DD)');
  }
  if (
    d.fechaSalida &&
    d.fechaLlegada &&
    esFechaSii(d.fechaSalida) &&
    esFechaSii(d.fechaLlegada) &&
    d.fechaLlegada < d.fechaSalida
  ) {
    errores.push('Transporte: la fecha de llegada es anterior a la de salida');
  }
  if (!vacio(d.horaSalida) && !HORA.test(d.horaSalida!)) {
    errores.push('Transporte: hora de salida inválida (HH:MM)');
  }
  return errores;
}

/**
 * Área <Transporte> en el orden del XSD (Patente, PatenteCarro, RUTTrans, Chofer, DirDest,
 * CmnaDest, CiudadDest, FchSalida, HraSalida, FchLlegada), o `undefined` si no corresponde.
 * Supone el documento ya validado.
 */
export function construirTransporteSii(doc: DocumentoDte): Record<string, unknown> | undefined {
  if (!doc.transporte && !exigeTransporte(doc)) return undefined;
  const d: DatosTransporte = doc.transporte ?? {};
  const real = (v: string | undefined): v is string => !vacio(v) && !esMarcaSinDato(v);
  const texto = (v: string | undefined) => (vacio(v) ? undefined : textoSii(v!));
  const patente = (v: string | undefined) =>
    vacio(v) ? undefined : esMarcaSinDato(v) ? v : textoSii(v!).toUpperCase();

  const destinoDir = texto(d.direccionDestino) ?? texto(doc.receptor.direccion);
  const destinoComuna = texto(d.comunaDestino) ?? texto(doc.receptor.comuna);
  const destinoCiudad =
    texto(d.ciudadDestino) ?? (d.direccionDestino ? undefined : texto(doc.receptor.ciudad));

  const area: Record<string, unknown> = {};
  const poner = (tag: string, valor: unknown) => {
    if (valor !== undefined) area[tag] = valor;
  };
  poner('Patente', patente(d.patente));
  poner('PatenteCarro', patente(d.patenteCarro));
  poner('RUTTrans', real(d.rutTransportista) ? formatearRut(d.rutTransportista) : undefined);
  // <Chofer> exige RUTChofer y NombreChofer: con el RUT diferido no se puede informar.
  if (real(d.rutChofer)) {
    poner('Chofer', {
      RUTChofer: formatearRut(d.rutChofer),
      NombreChofer: texto(d.nombreChofer) ?? 'Sin Dato',
    });
  }
  poner('DirDest', destinoDir);
  poner('CmnaDest', destinoComuna);
  poner('CiudadDest', destinoCiudad);
  poner('FchSalida', real(d.fechaSalida) ? d.fechaSalida : undefined);
  poner(
    'HraSalida',
    vacio(d.horaSalida)
      ? undefined
      : d.horaSalida!.length === 5
        ? `${d.horaSalida}:00`
        : d.horaSalida,
  );
  poner('FchLlegada', vacio(d.fechaLlegada) ? undefined : d.fechaLlegada);
  return Object.keys(area).length > 0 ? area : undefined;
}
