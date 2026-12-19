import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { letraParaAncho, TIMBRE, type TimbreImpreso } from './pdf417';
import { UBICACIONES_TEXTO, type PlantillaConfig } from './plantilla-config';
import type { VistaDte } from './vista-dte';

export interface EmisorImpreso {
  oficinaSii: string;
  nroResolucion: number;
  /** Año de la resolución: el timbre se rotula «Res. N° 80 de 2014». */
  anioResolucion: string;
}

export interface ContextoPlantilla {
  dte: VistaDte;
  emisorImpreso: EmisorImpreso;
  config: PlantillaConfig;
  cedible: boolean;
  /** PDF417 del TED; null si el documento no lo tiene. */
  timbre: TimbreImpreso | null;
  /** Todos los bloques de texto, sin filtrar por tipo (para medir la capacidad). */
  todosLosTextos?: boolean;
  /**
   * Documento comercial (cotización u orden de compra): sin recuadro del SII, timbre ni acuse; con
   * sus propios rótulos, condiciones y leyenda.
   */
  comercial?: ContextoComercial;
}

export interface ContextoComercial {
  /** Bajo el número, en el recuadro: «Válida hasta el 30-11-2026». */
  recuadro?: string;
  /** Datos sueltos bajo el receptor: moneda, incoterm, entrega. */
  datos?: Array<{ etiqueta: string; valor: string }>;
  condiciones?: string;
  /** Al pie: «no es un documento tributario». */
  leyenda: string;
  /** Rótulos del receptor, de su identificación y del vencimiento. */
  etiquetas: { receptor: string; rut: string; vencimiento: string };
}

/** Medidas de cada papel en mm (Gotenberg recibe pulgadas: 8,5 × 11 y 8,5 × 13). */
export const PAPEL_MM = {
  carta: { ancho: 215.9, alto: 279.4 },
  oficio: { ancho: 215.9, alto: 330.2 },
} as const;

const FUENTES: Record<PlantillaConfig['pagina']['fuente'], string> = {
  sans: 'Arial, Helvetica, sans-serif',
  serif: "Georgia, 'Times New Roman', serif",
  condensada: "'Arial Narrow', 'Liberation Sans Narrow', Arial, sans-serif",
  mono: "'Courier New', 'Liberation Mono', monospace",
};

/**
 * El SII pide el timbre a 2 cm o más del borde izquierdo del papel: 21 mm, porque Chromium lo
 * imprime unas décimas a la izquierda de lo pedido (medido: 19,6 mm al pedir 20).
 */
export const TIMBRE_DESDE_BORDE_MM = 21;

/** Variables CSS y clases de <body> desde la configuración. */
export function estiloDe(config: PlantillaConfig, tipoDte: number) {
  const { pagina, logo, encabezado, receptor, detalle, referencias, totales, timbre } = config;
  const altoUtil = PAPEL_MM[pagina.papel].alto - 2 * pagina.margenMm;
  const variables = {
    '--primario': pagina.colorPrimario,
    '--texto': pagina.colorTexto,
    '--suave': pagina.colorSuave,
    '--linea': pagina.colorLineas,
    '--fuente': FUENTES[pagina.fuente],
    '--base': `${pagina.tamanoBase}pt`,
    '--alto-util': `${altoUtil.toFixed(1)}mm`,
    '--margen': `${pagina.margenMm}mm`,
    '--logo-alto': `${logo.altoMm}mm`,
    '--logo-ancho': `${logo.anchoMaxMm}mm`,
    '--logo-mb': `${logo.margenAbajoMm}mm`,
    '--logo-mr': `${logo.margenDerechaMm}mm`,
    '--nombre': `${encabezado.tamanoNombre}pt`,
    '--giro': `${encabezado.tamanoGiro}pt`,
    '--datos': `${encabezado.tamanoDatos}pt`,
    '--enc-detalle': detalle.colorEncabezado ?? pagina.colorPrimario,
    '--enc-detalle-texto': detalle.colorTextoEncabezado,
    '--detalle-letra': `${detalle.tamanoLetra}pt`,
    '--enc-ref': referencias.colorEncabezado ?? detalle.colorEncabezado ?? pagina.colorPrimario,
    '--enc-ref-texto': referencias.colorTextoEncabezado ?? detalle.colorTextoEncabezado,
    '--ref-letra': `${referencias.tamanoLetra}pt`,
    // Dentro del margen: con 12 mm de margen el timbre va a 9 mm del contenido; con 21 o más, pegado.
    '--timbre-izq': `${Math.max(0, TIMBRE_DESDE_BORDE_MM - pagina.margenMm)}mm`,
    '--timbre-alto': `${TIMBRE.altoMaxMm}mm`,
    '--totales-ancho': `${totales.anchoMm}mm`,
  };
  const clases = [
    `base-${config.base}`,
    `papel-${pagina.papel}`,
    `recuadro-${encabezado.esquinasRecuadro}`,
    `logo-${logo.posicion}`,
    `receptor-${receptor.diseno}`,
    `receptor-borde-${receptor.borde}`,
    receptor.fondo && 'receptor-fondo',
    `detalle-bordes-${detalle.bordes}`,
    `detalle-contorno-${detalle.contorno}`,
    detalle.filasAlternas && 'filas-alternas',
    `detalle-alto-${detalle.alto}`,
    `ref-contorno-${referencias.contorno}`,
    `ref-bordes-${referencias.bordes}`,
    `ref-${referencias.ubicacion}`,
    `totales-borde-${totales.borde}`,
    totales.fondo && 'totales-fondo',
    totales.totalDestacado && 'total-destacado',
    `acuse-${timbre.acuse}`,
    `acuse-borde-${timbre.bordeAcuse}`,
  ].filter(Boolean);
  return {
    // Los valores ya están validados por el esquema (colores #RRGGBB, números): no hay inyección.
    variables: Object.entries(variables)
      .map(([k, v]) => `${k}: ${v};`)
      .join(' '),
    clases: clases.join(' '),
    receptor: { [receptor.diseno]: true } as Record<string, boolean>,
    textos: textosPorUbicacion(config, tipoDte),
    detalleHastaPie: detalle.alto === 'hasta-pie',
  };
}

/**
 * Dónde van las referencias y qué columnas llevan. En las notas de crédito y débito la fecha y la
 * razón siempre van: son los campos mínimos de referencia del manual de muestras impresas.
 */
export function referenciasDe(
  config: PlantillaConfig,
  dte: Pick<VistaDte, 'esNota' | 'referencias'>,
) {
  const { ubicacion, mostrarFecha, razon } = config.referencias;
  return {
    juntoTotales: ubicacion === 'junto-totales',
    bajoDetalle: ubicacion === 'bajo-detalle',
    sobreDetalle: ubicacion === 'sobre-detalle',
    fecha: dte.esNota || mostrarFecha,
    razon:
      dte.esNota ||
      razon === 'siempre' ||
      (razon === 'si-hay' && dte.referencias.some((r) => r.razon)),
  };
}

/** «Res. N° 80 de 2014», la línea del timbre que dice qué resolución autoriza al emisor. */
function resolucion({ nroResolucion, anioResolucion }: EmisorImpreso): string {
  return `Res. N° ${nroResolucion}${anioResolucion ? ` de ${anioResolucion}` : ''}`;
}

/**
 * Bloques de texto de un tipo de documento agrupados por ubicación. Con `tipoDte` null van todos:
 * así se mide la capacidad en el peor caso (un texto sólo para guías también ocupa espacio).
 */
export function textosPorUbicacion(config: PlantillaConfig, tipoDte: number | null) {
  const visibles = config.textos.bloques.filter(
    (b) =>
      (b.contenido.trim() || b.titulo?.trim()) &&
      (tipoDte === null || b.tipos.length === 0 || b.tipos.includes(tipoDte)),
  );
  const en = (u: (typeof UBICACIONES_TEXTO)[number]) => visibles.filter((b) => b.ubicacion === u);
  return {
    bajoEncabezado: en('bajo-encabezado'),
    sobreDetalle: en('sobre-detalle'),
    juntoTotales: en('junto-totales'),
    pie: en('pie'),
  };
}

function carpetaPlantillas(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return join(dirname(require.resolve('@emite-dte/templates/package.json')), 'src');
}

let compilada: Handlebars.TemplateDelegate | undefined;
let css: string | undefined;

/** Compila la plantilla base una vez por proceso. */
export function renderizar(contexto: ContextoPlantilla): string {
  const carpeta = carpetaPlantillas();
  compilada ??= Handlebars.compile(readFileSync(join(carpeta, 'dte.html'), 'utf8'), {
    strict: false,
    noEscape: false,
  });
  css ??= readFileSync(join(carpeta, 'base.css'), 'utf8');
  const { detalle } = contexto.config;
  const texto = (i: VistaDte['items'][number]): string | undefined => {
    if (!i.descuento) return undefined;
    if (detalle.formatoDescuento === 'porcentaje') return i.descuentoPct ?? i.descuento;
    if (detalle.formatoDescuento === 'ambos' && i.descuentoPct) {
      return `${i.descuentoPct} (${i.descuento})`;
    }
    return i.descuento;
  };
  const items = contexto.dte.items.map((i) => ({ ...i, descuentoTexto: texto(i) }));
  const base = estiloDe(contexto.config, contexto.dte.tipo);
  // Las leyendas del timbre miden lo mismo que el código: la letra se calcula para ese ancho.
  const anchoTimbre = contexto.timbre?.anchoMm ?? TIMBRE.anchoObjetivoMm;
  const lineaResolucion = `${resolucion(contexto.emisorImpreso)} - Verifique documento: www.sii.cl`;
  const variablesTimbre =
    ` --timbre-ancho: ${anchoTimbre.toFixed(2)}mm;` +
    ` --leyenda-timbre: ${letraParaAncho(lineaResolucion, anchoTimbre)}pt;`;
  const estilo = {
    ...base,
    variables: base.variables + variablesTimbre,
    textos: contexto.todosLosTextos ? textosPorUbicacion(contexto.config, null) : base.textos,
    // La columna sólo si algún ítem tiene descuento: una columna vacía resta espacio al detalle.
    columnaDescuento: detalle.descuento === 'columna' && items.some((i) => i.descuentoTexto),
    referencias: referenciasDe(contexto.config, contexto.dte),
  };
  return compilada({
    ...contexto,
    dte: { ...contexto.dte, items },
    css,
    estilo,
    timbre: { svg: contexto.timbre?.svg ?? '', resolucion: resolucion(contexto.emisorImpreso) },
    etiquetas: contexto.comercial?.etiquetas ?? {
      receptor: 'Señor(es)',
      rut: 'R.U.T.',
      vencimiento: 'Vencimiento',
    },
  });
}
