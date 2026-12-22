import {
  TIPOS_CON_REFERENCIA_OBLIGATORIA,
  calcularTotales,
  netoDesdeBruto,
  type ResultadoTotales,
  type TipoDte,
} from '@emite-dte/shared';
import { nombreTipo } from '../formato';
import type { DteDetalle, Empresa, EstadoDte } from '../tipos';

/** Estado del formulario de emisión: los números se guardan como texto tal como se escriben. */
export interface LineaForm {
  clave: string;
  productoId?: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  cantidad: string;
  unidad: string;
  /** Neto, o con IVA si `preciosConIva` (sólo líneas afectas). */
  precio: string;
  descuentoPct: string;
  exento: boolean;
}

export interface ReferenciaForm {
  clave: string;
  tipoDocumento: string;
  folio: string;
  fecha: string;
  codigo: '' | '1' | '2' | '3';
  razon: string;
}

/**
 * Datos del traslado (Res. Ex. SII 144/2026). Patente, RUTs, nombre del chofer y fecha de salida
 * aceptan «Diferido» o «Sin Dato» cuando no se conocen al emitir.
 */
export interface TransporteForm {
  patente: string;
  patenteCarro: string;
  rutTransportista: string;
  rutChofer: string;
  nombreChofer: string;
  direccionDestino: string;
  comunaDestino: string;
  ciudadDestino: string;
  fechaSalida: string;
  horaSalida: string;
  fechaLlegada: string;
}

export const MARCAS_SIN_DATO = ['Diferido', 'Sin Dato'] as const;

export function transporteVacio(fechaSalida = ''): TransporteForm {
  return {
    patente: '',
    patenteCarro: '',
    rutTransportista: '',
    rutChofer: '',
    nombreChofer: '',
    direccionDestino: '',
    comunaDestino: '',
    ciudadDestino: '',
    fechaSalida,
    horaSalida: '',
    fechaLlegada: '',
  };
}

/**
 * La guía exige los datos del traslado salvo cuando el receptor retira (despacho 1); la factura
 * los lleva si el usuario indica que ampara el traslado.
 */
export function llevaTransporte(
  form: Pick<FormDte, 'tipoDte' | 'tipoDespacho' | 'amparaTraslado'>,
): boolean {
  if (form.tipoDte === 52) return form.tipoDespacho !== '1';
  return (form.tipoDte === 33 || form.tipoDte === 34) && form.amparaTraslado;
}

export interface FormDte {
  tipoDte: TipoDte;
  fechaEmision: string;
  formaPago: 1 | 2 | 3;
  fechaVencimiento: string;
  receptorRut: string;
  direccionId: string;
  contacto: string;
  lineas: LineaForm[];
  referencias: ReferenciaForm[];
  descuentoGlobalPct: string;
  preciosConIva: boolean;
  indTraslado: string;
  tipoDespacho: string;
  /** Factura (33/34) que ampara el traslado de bienes: lleva datos de transporte. */
  amparaTraslado: boolean;
  transporte: TransporteForm;
  observaciones: string;
  /** Nota de crédito por devolución: lo devuelto vuelve al stock al emitirla. */
  devolucionStock?: boolean;
}

let secuencia = 0;
export const nuevaClave = (): string => `k${(secuencia += 1)}`;

export function lineaVacia(): LineaForm {
  return {
    clave: nuevaClave(),
    codigo: '',
    nombre: '',
    descripcion: '',
    cantidad: '1',
    unidad: 'UN',
    precio: '',
    descuentoPct: '',
    exento: false,
  };
}

export function referenciaVacia(fecha: string): ReferenciaForm {
  return { clave: nuevaClave(), tipoDocumento: '', folio: '', fecha, codigo: '', razon: '' };
}

/** Tipos de documento propio que una nota modifica y que el SII busca al recibirla. */
const TIPOS_DTE_REFERENCIADOS = new Set(['33', '34', '52', '56', '61']);

/**
 * Tipo y folio del documento propio que referencia una nota de crédito o débito, o `null` si la
 * referencia es de otra cosa (orden de compra, HES, cotización) o está a medio escribir.
 */
export function documentoReferenciado(
  tipoDte: number,
  ref: Pick<ReferenciaForm, 'tipoDocumento' | 'folio'>,
): { tipo: number; folio: number } | null {
  if (tipoDte !== 61 && tipoDte !== 56) return null;
  const tipo = ref.tipoDocumento.trim();
  const folio = ref.folio.trim();
  if (!TIPOS_DTE_REFERENCIADOS.has(tipo) || !/^\d{1,10}$/.test(folio) || Number(folio) < 1) {
    return null;
  }
  return { tipo: Number(tipo), folio: Number(folio) };
}

/**
 * Aviso para una nota cuyo documento referenciado el SII no aceptó: el SII rechaza la nota si no
 * recibió ese documento (visto en Maullin el 18-12-2026) y el folio de la nota se pierde. Sin
 * aviso (`null`) para lo aceptado y para el historial importado, que el SII ya tiene.
 */
export function avisoReferencia(doc: {
  tipoDte: number;
  folio: number | null;
  estado: EstadoDte;
}): string | null {
  const documento = `${nombreTipo(doc.tipoDte).toLowerCase()} N° ${doc.folio ?? ''}`.trim();
  switch (doc.estado) {
    case 'rechazado':
      return `El SII rechazó la ${documento}: no la tiene registrada, así que también rechazará esta nota y su folio se perderá.`;
    case 'folio_anulado':
      return `El folio de la ${documento} está anulado en el SII: rechazará esta nota y su folio se perderá.`;
    case 'emitido':
    case 'enviado_sii':
      return `La ${documento} aún no tiene respuesta del SII. Si resulta rechazada, esta nota también lo será: conviene esperar a que quede aceptada.`;
    default:
      return null;
  }
}

/** "4.201,68", "4201.68", "$ 12.345" → número; vacío o inválido → NaN. */
export function leerNumero(texto: string): number {
  let v = texto.replace(/[$\s]/g, '');
  if (v === '') return NaN;
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  return Number(v);
}

/** Precio unitario neto de la línea (convierte desde el bruto si corresponde, a dos decimales). */
export function precioNeto(linea: LineaForm, form: Pick<FormDte, 'preciosConIva'>): number {
  const n = leerNumero(linea.precio);
  if (!Number.isFinite(n)) return NaN;
  return form.preciosConIva && !linea.exento ? netoDesdeBruto(n) : n;
}

export interface Calculo {
  resultado: ResultadoTotales;
  errores: string[];
}

/** Totales en vivo con las mismas reglas que firma el servidor, y lo que impide emitir. */
export function calcular(form: FormDte): Calculo {
  const errores: string[] = [];
  const exentoForzado = form.tipoDte === 34;
  const items = form.lineas.map((l, i) => {
    const cantidad = leerNumero(l.cantidad);
    const precio = precioNeto({ ...l, exento: l.exento || exentoForzado }, form);
    const descuento = l.descuentoPct ? leerNumero(l.descuentoPct) : undefined;
    if (!l.nombre.trim()) errores.push(`Línea ${i + 1}: falta el nombre`);
    if (!(cantidad > 0)) errores.push(`Línea ${i + 1}: cantidad inválida`);
    if (!(precio >= 0)) errores.push(`Línea ${i + 1}: precio inválido`);
    if (descuento !== undefined && !(descuento >= 0 && descuento <= 100)) {
      errores.push(`Línea ${i + 1}: descuento inválido`);
    }
    return {
      cantidad: cantidad > 0 ? cantidad : 0,
      precioUnitario: precio >= 0 ? precio : 0,
      descuentoPorcentaje: descuento !== undefined && descuento >= 0 ? descuento : undefined,
      exento: l.exento || exentoForzado,
    };
  });
  const dg = form.descuentoGlobalPct ? leerNumero(form.descuentoGlobalPct) : 0;
  if (!(dg >= 0 && dg <= 100)) errores.push('Descuento global inválido');
  if (!form.receptorRut) errores.push('Elija el cliente');
  if (form.lineas.length === 0) errores.push('Agregue al menos una línea');
  if (form.lineas.length > 60) errores.push('Máximo 60 líneas');
  if (TIPOS_CON_REFERENCIA_OBLIGATORIA.includes(form.tipoDte) && form.referencias.length === 0) {
    errores.push('Las notas de crédito y débito deben referenciar el documento que modifican');
  }
  form.referencias.forEach((r, i) => {
    if (!r.tipoDocumento || !r.folio || !r.fecha) {
      errores.push(`Referencia ${i + 1}: falta tipo, folio o fecha`);
    }
  });
  if (form.tipoDte === 52 && !form.indTraslado) errores.push('Indique el tipo de traslado');
  errores.push(...erroresTransporte(form));
  if (form.formaPago === 2 && form.fechaVencimiento && form.fechaVencimiento < form.fechaEmision) {
    errores.push('El vencimiento es anterior a la emisión');
  }
  const resultado = calcularTotales(items, {
    descuentoGlobalPorcentaje: dg > 0 && dg <= 100 ? dg : undefined,
  });
  // Una nota que sólo corrige texto (CodRef 2) va con montos en cero; el resto debe tener total.
  const corrigeTexto = form.referencias.some((r) => r.codigo === '2');
  if (resultado.totales.total <= 0 && form.lineas.length > 0 && !corrigeTexto) {
    errores.push('El total es cero');
  }
  return { resultado, errores };
}

/** Cuerpo de POST /dtes. Las líneas del catálogo viajan con su productoId. */
export function cuerpoDte(
  form: FormDte,
  emisorId: string,
  emitir: boolean,
): Record<string, unknown> {
  const exentoForzado = form.tipoDte === 34;
  const dg = form.descuentoGlobalPct ? leerNumero(form.descuentoGlobalPct) : 0;
  return {
    emisorId,
    tipoDte: form.tipoDte,
    emitir,
    fechaEmision: form.fechaEmision,
    ...(form.tipoDte !== 52 ? { formaPago: form.formaPago } : {}),
    ...(form.formaPago === 2 && form.fechaVencimiento
      ? { fechaVencimiento: form.fechaVencimiento }
      : {}),
    receptor: {
      rut: form.receptorRut,
      ...(form.direccionId ? { direccionId: form.direccionId } : {}),
      ...(form.contacto ? { contacto: form.contacto } : {}),
    },
    items: form.lineas.map((l) => {
      const descuento = l.descuentoPct ? leerNumero(l.descuentoPct) : 0;
      const exento = l.exento || exentoForzado;
      return {
        ...(l.productoId ? { productoId: l.productoId } : {}),
        ...(l.codigo.trim() ? { codigo: l.codigo.trim() } : {}),
        nombre: l.nombre.trim(),
        ...(l.descripcion.trim() ? { descripcion: l.descripcion.trim() } : {}),
        cantidad: leerNumero(l.cantidad),
        ...(l.unidad.trim() ? { unidad: l.unidad.trim().toUpperCase().slice(0, 4) } : {}),
        precioUnitario: precioNeto({ ...l, exento }, form),
        ...(descuento > 0 ? { descuentoPorcentaje: descuento } : {}),
        exento,
      };
    }),
    ...(form.referencias.length > 0
      ? {
          referencias: form.referencias.map((r) => ({
            tipoDocumento: r.tipoDocumento.trim(),
            folio: r.folio.trim(),
            fecha: r.fecha,
            ...(r.codigo ? { codigo: Number(r.codigo) } : {}),
            ...(r.razon.trim() ? { razon: r.razon.trim() } : {}),
          })),
        }
      : {}),
    ...(dg > 0 ? { descuentoGlobalPorcentaje: dg } : {}),
    ...(form.tipoDte === 52 && form.indTraslado
      ? {
          guia: {
            indTraslado: Number(form.indTraslado),
            ...(form.tipoDespacho ? { tipoDespacho: Number(form.tipoDespacho) } : {}),
          },
        }
      : {}),
    ...(llevaTransporte(form) ? { transporte: cuerpoTransporte(form.transporte) } : {}),
    ...(form.observaciones.trim() ? { observaciones: form.observaciones.trim() } : {}),
    ...(form.tipoDte === 61 && form.devolucionStock ? { devolucionStock: true } : {}),
  };
}

function cuerpoTransporte(t: TransporteForm): Record<string, string> {
  const cuerpo: Record<string, string> = {};
  for (const [campo, valor] of Object.entries(t)) {
    const v = valor.trim();
    if (v) cuerpo[campo] = campo === 'patente' || campo === 'patenteCarro' ? mayusPatente(v) : v;
  }
  return cuerpo;
}

const esMarca = (v: string) => (MARCAS_SIN_DATO as readonly string[]).includes(v);
const mayusPatente = (v: string) => (esMarca(v) ? v : v.toUpperCase().replace(/\s+/g, ''));

function erroresTransporte(form: FormDte): string[] {
  if (!llevaTransporte(form)) return [];
  const t = form.transporte;
  const errores: string[] = [];
  if (form.tipoDte === 52) {
    const faltan = [
      [t.patente, 'patente'],
      [t.rutTransportista, 'RUT del transportista'],
      [t.rutChofer, 'RUT del chofer'],
      [t.nombreChofer, 'nombre del chofer'],
      [t.fechaSalida, 'fecha de salida'],
    ]
      .filter(([v]) => !v!.trim())
      .map(([, n]) => n);
    if (faltan.length > 0) {
      errores.push(`Transporte: falta ${faltan.join(', ')} (o márquelo «Diferido» / «Sin Dato»)`);
    }
  }
  if (mayusPatente(t.patente.trim()).length > 8 || mayusPatente(t.patenteCarro.trim()).length > 8) {
    errores.push('Transporte: la patente tiene máximo 8 caracteres');
  }
  if (t.nombreChofer.trim().length > 30) errores.push('Transporte: nombre del chofer de máximo 30');
  if (
    t.fechaLlegada &&
    t.fechaSalida &&
    !esMarca(t.fechaSalida) &&
    t.fechaLlegada < t.fechaSalida
  ) {
    errores.push('Transporte: la llegada es anterior a la salida');
  }
  return errores;
}

/** Número para un campo de texto del formulario, con coma decimal (como lo escribe el usuario). */
const texto = (n: number): string => String(n).replace('.', ',');

/** Líneas del formulario copiadas de las de un documento (editar, duplicar, repetir, notas). */
export function lineasDesdeItems(items: DteDetalle['items']): LineaForm[] {
  return items.map((i) => ({
    clave: nuevaClave(),
    productoId: i.productoId ?? undefined,
    codigo: i.codigo ?? '',
    nombre: i.nombre,
    descripcion: i.descripcion ?? '',
    cantidad: texto(i.cantidad),
    unidad: i.unidad ?? '',
    precio: texto(i.precioUnitario),
    descuentoPct: i.descuentoPct ? texto(i.descuentoPct) : '',
    exento: i.exento,
  }));
}

/**
 * Copia de un documento como punto de partida de uno nuevo («Duplicar»): mismas líneas, cliente,
 * dirección y descuento, con fecha de hoy, vencimiento según la condición de pago del cliente, sin
 * observaciones y sin referencias (salvo en una nota, que no se emite sin la suya).
 */
export function formDuplicado(d: DteDetalle, cliente: Empresa | null, hoy: string): FormDte {
  const base = formDesdeDte(d, cliente);
  const esNota = d.tipoDte === 61 || d.tipoDte === 56;
  const credito = cliente?.condicionPago === 'credito';
  return {
    ...base,
    fechaEmision: hoy,
    formaPago: cliente ? (credito ? 2 : 1) : base.formaPago,
    fechaVencimiento:
      cliente && credito && cliente.diasCredito > 0 ? sumarDiasIso(hoy, cliente.diasCredito) : '',
    referencias: esNota ? base.referencias : [],
    observaciones: '',
    transporte: { ...base.transporte, fechaSalida: hoy, horaSalida: '', fechaLlegada: '' },
  };
}

/** AAAA-MM-DD más n días, sin pasar por la zona horaria. */
function sumarDiasIso(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number);
  const f = new Date(Date.UTC(a!, m! - 1, d! + dias));
  return f.toISOString().slice(0, 10);
}

/**
 * Formulario desde un borrador guardado, para editarlo con la misma emisión guiada. La dirección se
 * elige entre las del cliente por coincidencia con la que quedó en el borrador.
 */
export function formDesdeDte(d: DteDetalle, cliente: Empresa | null): FormDte {
  const s = d.receptorSnapshot;
  const direccion =
    cliente?.direcciones.find((x) => x.direccion === s.direccion && x.comuna === s.comuna) ??
    cliente?.direcciones.find((x) => x.esPrincipal);
  return {
    tipoDte: d.tipoDte as TipoDte,
    fechaEmision: d.fechaEmision.slice(0, 10),
    formaPago: (d.formaPago as 1 | 2 | 3) ?? 1,
    fechaVencimiento: d.fechaVencimiento?.slice(0, 10) ?? '',
    receptorRut: s.rut,
    direccionId: direccion?.id ?? '',
    contacto: s.contacto && s.contacto !== cliente?.contactos[0]?.nombre ? s.contacto : '',
    lineas: lineasDesdeItems(d.items),
    referencias: d.referencias.map((r) => ({
      clave: nuevaClave(),
      tipoDocumento: r.tipoDocRef,
      folio: r.folioRef,
      fecha: r.fechaRef.slice(0, 10),
      codigo: r.codigoRef ? (String(r.codigoRef) as '1' | '2' | '3') : '',
      razon: r.razon ?? '',
    })),
    descuentoGlobalPct: d.descuentoGlobalPct ? texto(d.descuentoGlobalPct) : '',
    preciosConIva: false,
    indTraslado: d.indTraslado ? String(d.indTraslado) : '',
    tipoDespacho: d.tipoDespacho ? String(d.tipoDespacho) : '',
    amparaTraslado: d.tipoDte !== 52 && Boolean(d.transporte),
    transporte: { ...transporteVacio(), ...(d.transporte ?? {}) },
    observaciones: d.observaciones ?? '',
    devolucionStock: d.devuelveStock ?? false,
  };
}

/**
 * Cuerpo de PATCH /dtes/{id}: el formulario completo, con `null` y listas vacías explícitas para
 * que lo que el usuario quitó (vencimiento, referencias, descuento, guía) se quite también en el
 * borrador; en un PATCH, lo que no viene se conserva.
 */
export function cuerpoEdicion(form: FormDte): Record<string, unknown> {
  const { emisorId: _e, emitir: _x, ...cuerpo } = cuerpoDte(form, '', false);
  return {
    fechaVencimiento: null,
    descuentoGlobalPorcentaje: null,
    guia: null,
    transporte: null,
    observaciones: null,
    referencias: [],
    devolucionStock: false,
    ...cuerpo,
  };
}
