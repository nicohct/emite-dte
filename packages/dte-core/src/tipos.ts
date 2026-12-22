import type { CodigoReferencia, FormaPago, TipoDte, Totales } from '@emite-dte/shared';

export type Ambiente = 'certificacion' | 'produccion';

/** Datos del emisor tal como van en <Emisor> del DTE. */
export interface Emisor {
  rut: string;
  razonSocial: string;
  giro: string;
  actecos: number[];
  direccion: string;
  comuna: string;
  ciudad: string;
  telefono?: string;
  correo?: string;
}

/** Datos del receptor tal como van en <Receptor> del DTE. */
export interface Receptor {
  rut: string;
  razonSocial: string;
  giro?: string;
  direccion?: string;
  comuna?: string;
  ciudad?: string;
  contacto?: string;
  correo?: string;
}

export interface ItemDte {
  nombre: string;
  descripcion?: string;
  codigo?: string;
  /** GTIN del producto (ya validado): va como segundo CdgItem, con su tipo (EAN13, EAN8…). */
  codigoBarras?: string;
  cantidad: number;
  unidad?: string;
  /** Precio unitario; puede tener decimales, el monto de la línea se redondea a pesos. */
  precioUnitario: number;
  descuentoPorcentaje?: number;
  descuentoMonto?: number;
  exento?: boolean;
}

export interface ReferenciaDte {
  /** Tipo de DTE (33, 52, 61...), código 801-815 o código libre de hasta 3 caracteres (COT, HES). */
  tipoDocumento: string;
  folio: string;
  fecha: string;
  codigo?: CodigoReferencia;
  razon?: string;
}

/**
 * Indicador de traslado de la guía de despacho (IndTraslado): 1 operación constituye venta,
 * 2 ventas por efectuar, 3 consignaciones, 4 entrega gratuita, 5 traslados internos,
 * 6 otros traslados no venta, 7 devolución de mercaderías, 8 traslado para exportación,
 * 9 venta para exportación.
 */
export type IndicadorTraslado = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/**
 * Tipo de despacho (TipoDespacho): 1 por cuenta del receptor, 2 por cuenta del emisor a
 * instalaciones del cliente, 3 por cuenta del emisor a otras instalaciones.
 */
export type TipoDespacho = 1 | 2 | 3;

export interface DatosGuia {
  indTraslado: IndicadorTraslado;
  tipoDespacho?: TipoDespacho;
}

/**
 * Marca de la Res. Ex. SII N° 144 de 2026 (resolutivo 4°) para un dato del traslado que no se
 * conoce al emitir: «Diferido» si se completará después (guía posterior o tercerizada) y «Sin
 * Dato» si no se informará en ese documento.
 */
export const MARCAS_SIN_DATO = ['Diferido', 'Sin Dato'] as const;
export type MarcaSinDato = (typeof MARCAS_SIN_DATO)[number];

/**
 * Datos del traslado (área <Transporte> del formato DTE 2.5) que exige la Res. Ex. SII N° 144 de
 * 2026 en la guía y en la factura que amparan el traslado de bienes. Cada dato puede ser una
 * {@link MarcaSinDato}. En el XML la marca va literal donde el esquema admite texto (patentes,
 * nombre del chofer); RUT y fechas con marca se omiten, porque el XSD no la admite, y la marca
 * queda en la base para la representación impresa.
 */
export interface DatosTransporte {
  /** Placa patente del vehículo (máx. 8). */
  patente?: string;
  /** Placa patente del carro, remolque o semirremolque (máx. 8). */
  patenteCarro?: string;
  rutTransportista?: string;
  rutChofer?: string;
  /** Nombre completo del chofer (máx. 30). */
  nombreChofer?: string;
  /** Destino efectivo; si falta, el destino es la dirección del receptor. */
  direccionDestino?: string;
  comunaDestino?: string;
  ciudadDestino?: string;
  /** Fecha de inicio del traslado (AAAA-MM-DD). */
  fechaSalida?: string;
  /** Hora de inicio del traslado (HH:MM o HH:MM:SS); opcional según la resolución. */
  horaSalida?: string;
  /** Fecha estimada de llegada; necesaria en traslados de más de un día. */
  fechaLlegada?: string;
}

/** Documento listo para timbrar y firmar: todo lo que no es criptografía. */
export interface DocumentoDte {
  tipo: TipoDte;
  folio: number;
  fechaEmision: string;
  fechaVencimiento?: string;
  formaPago?: FormaPago;
  emisor: Emisor;
  receptor: Receptor;
  items: ItemDte[];
  referencias?: ReferenciaDte[];
  descuentoGlobalPorcentaje?: number;
  /** Obligatorio en guías de despacho (52). */
  guia?: DatosGuia;
  /** Datos del traslado: obligatorios en la guía con despacho del emisor (ver `exigeTransporte`). */
  transporte?: DatosTransporte;
}

export type { Totales } from '@emite-dte/shared';

/** Resultado de timbrar y firmar: lo que se persiste y nunca se modifica. */
export interface DteFirmado {
  tipo: TipoDte;
  folio: number;
  xml: string;
  ted: string;
  totales: Totales;
  firmadoEn: string;
}
