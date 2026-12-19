import { XMLParser } from 'fast-xml-parser';
import { TIPOS_DTE, formatearRut } from '@emite-dte/shared';
import { numeroALetras } from './numero-a-letras';

/** Lo que las plantillas reciben. Todo viene preformateado: la plantilla sólo coloca. */
export interface VistaDte {
  tipo: number;
  titulo: string;
  /** Número del documento; una cotización externa trae el de su sistema de origen («C-3008»). */
  folio: number | string;
  fechaEmision: string;
  fechaEmisionLarga: string;
  fechaVencimiento?: string;
  formaPago?: string;
  esGuia: boolean;
  esNota: boolean;
  emisor: {
    rut: string;
    rutConPuntos: string;
    razonSocial: string;
    giro: string;
    direccion: string;
    comuna: string;
    ciudad: string;
    telefono?: string;
    correo?: string;
  };
  receptor: {
    rut: string;
    rutConPuntos: string;
    razonSocial: string;
    giro?: string;
    direccion?: string;
    comuna?: string;
    ciudad?: string;
    contacto?: string;
    correo?: string;
  };
  items: Array<{
    nroLinea: number;
    codigo?: string;
    nombre: string;
    descripcion?: string;
    cantidad: string;
    unidad?: string;
    precioUnitario: string;
    /** Monto descontado de la línea, con formato. */
    descuento?: string;
    /** Porcentaje de descuento: el del XML o, si no viene, calculado sobre precio × cantidad. */
    descuentoPct?: string;
    monto: string;
    exento: boolean;
  }>;
  referencias: Array<{
    tipoDocumento: string;
    tipoDocumentoNombre: string;
    folio: string;
    fecha: string;
    razon?: string;
  }>;
  totales: {
    neto?: string;
    exento?: string;
    tasaIva?: string;
    iva?: string;
    total: string;
    totalNumero: number;
    totalEnLetras: string;
  };
  descuentoGlobal?: { glosa: string; valor: string };
  guia?: { indTraslado: string; tipoDespacho?: string };
  /**
   * Datos del traslado (Res. Ex. SII 144/2026). Los que el XML no puede llevar con «Diferido» o
   * «Sin Dato» (RUT y fechas) salen de lo guardado en `dtes.transporte`.
   */
  transporte?: {
    patente?: string;
    patenteCarro?: string;
    rutTransportista?: string;
    rutChofer?: string;
    nombreChofer?: string;
    destino?: string;
    fechaSalida?: string;
    horaSalida?: string;
    fechaLlegada?: string;
  };
  /** Bloque <TED> tal cual, para el PDF417. */
  ted: string;
}

const TITULOS: Record<number, string> = {
  33: 'FACTURA ELECTRÓNICA',
  34: 'FACTURA NO AFECTA O EXENTA ELECTRÓNICA',
  39: 'BOLETA ELECTRÓNICA',
  41: 'BOLETA EXENTA ELECTRÓNICA',
  52: 'GUÍA DE DESPACHO ELECTRÓNICA',
  56: 'NOTA DE DÉBITO ELECTRÓNICA',
  61: 'NOTA DE CRÉDITO ELECTRÓNICA',
};

const DOCUMENTOS_REFERENCIA: Record<string, string> = {
  801: 'Orden de compra',
  802: 'Nota de pedido',
  803: 'Contrato',
  804: 'Resolución',
  805: 'Proceso ChileCompra',
  806: 'Ficha ChileCompra',
  807: 'DUS',
  808: 'B/L',
  809: 'AWB',
  810: 'MIC/DTA',
  811: 'Carta de porte',
  812: 'Resolución SNA',
  813: 'Pasaporte',
  814: 'Certificado de depósito',
  815: 'Vale de prenda',
  COT: 'Cotización',
  HES: 'Hoja de entrada de servicio',
  HEM: 'Hoja de entrada de materiales',
  OC: 'Orden de compra',
};

const FORMAS_PAGO: Record<string, string> = { 1: 'Contado', 2: 'Crédito', 3: 'Sin costo' };

const IND_TRASLADO: Record<string, string> = {
  1: 'Operación constituye venta',
  2: 'Ventas por efectuar',
  3: 'Consignaciones',
  4: 'Entrega gratuita',
  5: 'Traslados internos',
  6: 'Otros traslados no venta',
  7: 'Devolución de mercaderías',
  8: 'Traslado para exportación',
  9: 'Venta para exportación',
};

const TIPO_DESPACHO: Record<string, string> = {
  1: 'Por cuenta del receptor',
  2: 'Por cuenta del emisor a instalaciones del cliente',
  3: 'Por cuenta del emisor a otras instalaciones',
};

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export function pesos(valor: number | string | undefined): string {
  if (valor === undefined || valor === '') return '';
  const n = typeof valor === 'string' ? Number(valor) : valor;
  return `$ ${Math.round(n).toLocaleString('es-CL')}`;
}

export function cantidad(valor: string | number): string {
  const n = Number(valor);
  return Number.isInteger(n) ? String(n) : n.toLocaleString('es-CL', { maximumFractionDigits: 3 });
}

export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}-${m}-${a}`;
}

export function fechaLarga(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${Number(d)} de ${MESES[Number(m) - 1]} de ${a}`;
}

function texto(valor: unknown): string | undefined {
  if (valor === undefined || valor === null || valor === '') return undefined;
  return String(valor);
}

function lista<T>(valor: T | T[] | undefined): T[] {
  if (valor === undefined) return [];
  return Array.isArray(valor) ? valor : [valor];
}

type Nodo = Record<string, unknown>;

/** Construye la vista desde el XML firmado: el PDF siempre refleja el documento legal. */
/**
 * `transporteGuardado`: lo de `dtes.transporte`, para mostrar las marcas «Diferido»/«Sin Dato» de
 * los datos que el XML omite (RUT y fechas). Sin él se muestra sólo lo del XML.
 */
export function vistaDesdeXml(xml: string, transporteGuardado?: unknown): VistaDte {
  const parser = new XMLParser({
    ignoreAttributes: true,
    ignoreDeclaration: true,
    parseTagValue: false,
    trimValues: true,
  });
  const raiz = parser.parse(xml) as { DTE?: { Documento?: Nodo } };
  const documento = raiz.DTE?.Documento;
  if (!documento) throw new Error('El XML no contiene DTE/Documento');
  const enc = documento.Encabezado as Nodo;
  const idDoc = enc.IdDoc as Nodo;
  const emisor = enc.Emisor as Nodo;
  const receptor = enc.Receptor as Nodo;
  const totales = enc.Totales as Nodo;
  const tipo = Number(idDoc.TipoDTE);
  const fechaEmision = String(idDoc.FchEmis);
  const total = Number(totales.MntTotal);

  const ted = /<TED version="1.0">[\s\S]*?<\/TED>/.exec(xml)?.[0] ?? '';

  const descuentoGlobal = lista(documento.DscRcgGlobal as Nodo | Nodo[] | undefined).find(
    (d) => d.TpoMov === 'D',
  );

  return {
    tipo,
    titulo: TITULOS[tipo] ?? TIPOS_DTE[tipo as keyof typeof TIPOS_DTE] ?? `DTE ${tipo}`,
    folio: Number(idDoc.Folio),
    fechaEmision: fechaCorta(fechaEmision),
    fechaEmisionLarga: fechaLarga(fechaEmision),
    fechaVencimiento: texto(idDoc.FchVenc) ? fechaCorta(String(idDoc.FchVenc)) : undefined,
    formaPago: texto(idDoc.FmaPago) ? FORMAS_PAGO[String(idDoc.FmaPago)] : undefined,
    esGuia: tipo === 52,
    esNota: tipo === 56 || tipo === 61,
    emisor: {
      rut: String(emisor.RUTEmisor),
      rutConPuntos: formatearRut(String(emisor.RUTEmisor), true),
      razonSocial: String(emisor.RznSoc ?? emisor.RznSocEmisor ?? ''),
      giro: String(emisor.GiroEmis ?? emisor.GiroEmisor ?? ''),
      direccion: String(emisor.DirOrigen ?? ''),
      comuna: String(emisor.CmnaOrigen ?? ''),
      ciudad: String(emisor.CiudadOrigen ?? ''),
      telefono: texto(emisor.Telefono),
      correo: texto(emisor.CorreoEmisor),
    },
    receptor: {
      rut: String(receptor.RUTRecep),
      rutConPuntos: formatearRut(String(receptor.RUTRecep), true),
      razonSocial: String(receptor.RznSocRecep ?? ''),
      giro: texto(receptor.GiroRecep),
      direccion: texto(receptor.DirRecep),
      comuna: texto(receptor.CmnaRecep),
      ciudad: texto(receptor.CiudadRecep),
      contacto: texto(receptor.Contacto),
      correo: texto(receptor.CorreoRecep),
    },
    items: lista(documento.Detalle as Nodo | Nodo[] | undefined).map((d) => {
      const codigo = d.CdgItem as Nodo | undefined;
      return {
        nroLinea: Number(d.NroLinDet),
        codigo: codigo ? texto(codigo.VlrCodigo) : undefined,
        nombre: String(d.NmbItem ?? ''),
        descripcion: texto(d.DscItem),
        cantidad: texto(d.QtyItem) ? cantidad(String(d.QtyItem)) : '',
        unidad: texto(d.UnmdItem),
        precioUnitario: texto(d.PrcItem) ? pesos(String(d.PrcItem)) : '',
        descuento: texto(d.DescuentoMonto) ? pesos(String(d.DescuentoMonto)) : undefined,
        descuentoPct: porcentajeDescuento(d),
        monto: pesos(String(d.MontoItem)),
        exento: String(d.IndExe ?? '') === '1',
      };
    }),
    referencias: lista(documento.Referencia as Nodo | Nodo[] | undefined).map((r) => ({
      tipoDocumento: String(r.TpoDocRef),
      tipoDocumentoNombre:
        DOCUMENTOS_REFERENCIA[String(r.TpoDocRef)] ??
        TIPOS_DTE[Number(r.TpoDocRef) as keyof typeof TIPOS_DTE] ??
        String(r.TpoDocRef),
      folio: String(r.FolioRef),
      fecha: fechaCorta(String(r.FchRef)),
      razon: texto(r.RazonRef),
    })),
    totales: {
      neto: texto(totales.MntNeto) ? pesos(String(totales.MntNeto)) : undefined,
      exento: texto(totales.MntExe) ? pesos(String(totales.MntExe)) : undefined,
      tasaIva: texto(totales.TasaIVA) ? `${Number(totales.TasaIVA)}%` : undefined,
      iva: texto(totales.IVA) ? pesos(String(totales.IVA)) : undefined,
      total: pesos(total),
      totalNumero: total,
      totalEnLetras: `${numeroALetras(total)} pesos`,
    },
    descuentoGlobal: descuentoGlobal
      ? {
          glosa: String(descuentoGlobal.GlosaDR ?? 'Descuento'),
          valor:
            descuentoGlobal.TpoValor === '%'
              ? `${descuentoGlobal.ValorDR}%`
              : pesos(String(descuentoGlobal.ValorDR)),
        }
      : undefined,
    guia:
      tipo === 52
        ? {
            indTraslado: IND_TRASLADO[String(idDoc.IndTraslado)] ?? String(idDoc.IndTraslado ?? ''),
            tipoDespacho: texto(idDoc.TipoDespacho)
              ? TIPO_DESPACHO[String(idDoc.TipoDespacho)]
              : undefined,
          }
        : undefined,
    transporte: vistaTransporte(enc.Transporte as Nodo | undefined, transporteGuardado),
    ted,
  };
}

const MARCAS = ['Diferido', 'Sin Dato'];

function vistaTransporte(
  t: Nodo | undefined,
  guardado: unknown,
): VistaDte['transporte'] | undefined {
  const g = (guardado && typeof guardado === 'object' ? guardado : {}) as Record<string, unknown>;
  const marca = (campo: string) =>
    typeof g[campo] === 'string' && MARCAS.includes(g[campo] as string)
      ? (g[campo] as string)
      : undefined;
  const rut = (valor: unknown) => (texto(valor) ? formatearRut(String(valor), true) : undefined);
  const chofer = (t?.Chofer ?? {}) as Nodo;
  const destino = [texto(t?.DirDest), texto(t?.CmnaDest), texto(t?.CiudadDest)]
    .filter(Boolean)
    .join(', ');
  const vista = {
    patente: texto(t?.Patente) ?? marca('patente'),
    patenteCarro: texto(t?.PatenteCarro) ?? marca('patenteCarro'),
    rutTransportista: rut(t?.RUTTrans) ?? marca('rutTransportista'),
    rutChofer: rut(chofer.RUTChofer) ?? marca('rutChofer'),
    nombreChofer: texto(chofer.NombreChofer) ?? marca('nombreChofer'),
    destino: destino || undefined,
    fechaSalida: texto(t?.FchSalida) ? fechaCorta(String(t!.FchSalida)) : marca('fechaSalida'),
    horaSalida: texto(t?.HraSalida) ? String(t!.HraSalida).slice(0, 5) : undefined,
    fechaLlegada: texto(t?.FchLlegada) ? fechaCorta(String(t!.FchLlegada)) : undefined,
  };
  return Object.values(vista).some(Boolean) ? vista : undefined;
}

/** «10%» o «12,5%»: `DescuentoPct` del XML, o el monto sobre precio × cantidad. */
function porcentajeDescuento(d: Nodo): string | undefined {
  const formato = (n: number) =>
    `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 }).format(n)}%`;
  if (texto(d.DescuentoPct)) return formato(Number(d.DescuentoPct));
  const monto = Number(d.DescuentoMonto);
  const bruto = Number(d.PrcItem) * Number(d.QtyItem ?? 1);
  return monto > 0 && bruto > 0 ? formato((monto * 100) / bruto) : undefined;
}
