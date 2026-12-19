import { z } from 'zod';

/**
 * Configuración de una plantilla del PDF (docs/06, ADR-021). Todo lo que se puede cambiar sin tocar
 * los bloques obligatorios del SII: el contenido del recuadro rojo, el timbre (medidas, posición y
 * leyendas) y el texto legal del acuse no tienen opciones.
 *
 * Cada sección tiene valores por omisión: una configuración parcial (o la de la versión 1, plana)
 * se completa al leerla. Las tres bases cambian los valores de partida y un poco de CSS.
 */

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color hexadecimal #RRGGBB');
const texto = (max: number) => z.string().max(max).optional();
const mm = (min: number, max: number, def: number) => z.number().min(min).max(max).default(def);
const pt = (min: number, max: number, def: number) => z.number().min(min).max(max).default(def);
const borde = z.enum(['ninguno', 'fino', 'grueso', 'redondeado']);
/** Líneas dentro de una tabla: entre filas, entre columnas, ambas o ninguna. */
const lineasInteriores = z.enum(['horizontales', 'verticales', 'todos', 'ninguno']);

export const BASES = ['clasica', 'compacta', 'destacada'] as const;

export const UBICACIONES_TEXTO = [
  'bajo-encabezado',
  'sobre-detalle',
  'junto-totales',
  'pie',
] as const;

const esquemaBloqueTexto = z.object({
  ubicacion: z.enum(UBICACIONES_TEXTO).default('pie'),
  /** Tipos de documento donde aparece (0: cotización); vacío: en todos. */
  tipos: z
    .array(
      z
        .number()
        .int()
        .refine((t) => t === 0 || (t >= 30 && t <= 999), 'Tipo de documento'),
    )
    .max(20)
    .default([]),
  titulo: z.string().max(80).optional(),
  contenido: z.string().max(1500).default(''),
  borde: borde.default('ninguno'),
  fondo: z.boolean().default(false),
});

/** Los cuatro campos fijos y la nota por tipo de la primera versión de la sección, como bloques. */
function textosDesdeCamposFijos(valor: unknown): unknown {
  if (!valor || typeof valor !== 'object' || 'bloques' in valor) return valor;
  const v = valor as Record<string, unknown>;
  const txt = (k: string) =>
    typeof v[k] === 'string' && (v[k] as string).trim() ? (v[k] as string) : null;
  const bloques: Array<Record<string, unknown>> = [];
  const fijo = (k: string, ubicacion: string, borde = 'ninguno') => {
    const c = txt(k);
    if (c) bloques.push({ ubicacion, contenido: c, borde });
  };
  fijo('bajoEncabezado', 'bajo-encabezado');
  fijo('sobreDetalle', 'sobre-detalle');
  fijo('condiciones', 'junto-totales');
  // El pie se dibujaba en un recuadro redondeado.
  fijo('pie', 'pie', 'redondeado');
  for (const [tipo, contenido] of Object.entries((v.porTipo ?? {}) as Record<string, unknown>)) {
    if (typeof contenido === 'string' && contenido.trim()) {
      bloques.push({ ubicacion: 'sobre-detalle', contenido, tipos: [Number(tipo)] });
    }
  }
  return { bloques };
}
export type Base = (typeof BASES)[number];

export const esquemaPlantillaConfig = z.object({
  /** Punto de partida; agrega el CSS propio de la base (`base-<nombre>`). */
  base: z.enum(BASES).default('clasica'),
  pagina: z
    .object({
      papel: z.enum(['carta', 'oficio']).default('carta'),
      margenMm: mm(6, 25, 12),
      fuente: z.enum(['sans', 'serif', 'condensada', 'mono']).default('sans'),
      tamanoBase: pt(7, 12, 9.5),
      colorTexto: color.default('#111111'),
      colorPrimario: color.default('#1f2937'),
      /** Fondos suaves (receptor, filas alternadas, totales). */
      colorSuave: color.default('#f3f4f6'),
      /** Líneas y bordes de todas las tablas y recuadros (salvo el recuadro rojo del SII). */
      colorLineas: color.default('#bbbbbb'),
    })
    .default({}),
  logo: z
    .object({
      /** data URL PNG, JPG o SVG (el navegador reduce las imágenes grandes). */
      dataUrl: z
        .string()
        .regex(/^data:image\/(png|jpeg|svg\+xml);base64,[A-Za-z0-9+/=]+$/, 'data URL de imagen')
        .max(400_000)
        .optional(),
      altoMm: mm(6, 40, 22),
      anchoMaxMm: mm(15, 110, 60),
      /** Respecto del nombre del emisor. */
      posicion: z.enum(['arriba', 'izquierda', 'centro']).default('arriba'),
      margenAbajoMm: mm(0, 15, 2),
      margenDerechaMm: mm(0, 15, 4),
    })
    .default({}),
  encabezado: z
    .object({
      tamanoNombre: pt(9, 24, 14),
      tamanoGiro: pt(6, 14, 9.5),
      tamanoDatos: pt(6, 14, 9.5),
      mostrarGiro: z.boolean().default(true),
      mostrarDireccion: z.boolean().default(true),
      mostrarContacto: z.boolean().default(true),
      /** Esquinas del recuadro del SII (su contenido y su color son fijos). */
      esquinasRecuadro: z.enum(['redondeadas', 'rectas']).default('redondeadas'),
    })
    .default({}),
  receptor: z
    .object({
      diseno: z.enum(['tabla', 'dos-columnas', 'bloque']).default('tabla'),
      borde: borde.default('redondeado'),
      fondo: z.boolean().default(false),
      titulo: texto(40),
      mostrarGiro: z.boolean().default(true),
      mostrarContacto: z.boolean().default(true),
    })
    .default({}),
  detalle: z
    .object({
      mostrarCodigo: z.boolean().default(true),
      mostrarUnidad: z.boolean().default(true),
      mostrarDescripcion: z.boolean().default(true),
      titulos: z
        .object({
          codigo: z.string().max(20).default('Código'),
          detalle: z.string().max(30).default('Detalle'),
          cantidad: z.string().max(20).default('Cantidad'),
          unidad: z.string().max(12).default('Unid.'),
          precio: z.string().max(20).default('P. unitario'),
          descuento: z.string().max(20).default('Desc.'),
          total: z.string().max(20).default('Total'),
        })
        .default({}),
      /** Vacío: el color principal. */
      colorEncabezado: color.optional(),
      colorTextoEncabezado: color.default('#ffffff'),
      filasAlternas: z.boolean().default(false),
      bordes: lineasInteriores.default('horizontales'),
      /**
       * Alto de la tabla: según las líneas del documento, o hasta el pie (llena el espacio libre de
       * la hoja con las líneas de las columnas hasta el final, y todas las facturas se ven iguales).
       */
      alto: z.enum(['contenido', 'hasta-pie']).default('contenido'),
      /**
       * Descuento por línea: bajo el precio, o en una columna propia (sólo aparece si el documento
       * tiene algún descuento). Como porcentaje, monto o ambos.
       */
      descuento: z.enum(['bajo-precio', 'columna']).default('bajo-precio'),
      formatoDescuento: z.enum(['monto', 'porcentaje', 'ambos']).default('monto'),
      /** Contorno de la tabla completa, como el del receptor. */
      contorno: borde.default('ninguno'),
      tamanoLetra: pt(6.5, 12, 9.5),
    })
    .default({}),
  /**
   * Tabla de referencias (orden de compra, guía, cotización; obligatoria en notas de crédito y
   * débito). En las notas siempre muestra fecha y razón: son los campos mínimos del SII.
   */
  referencias: z
    .object({
      /** Junto a los totales, a todo el ancho bajo el detalle o sobre él (orden del manual del SII). */
      ubicacion: z
        .enum(['junto-totales', 'bajo-detalle', 'sobre-detalle'])
        .default('junto-totales'),
      titulo: texto(40),
      contorno: borde.default('fino'),
      bordes: lineasInteriores.default('horizontales'),
      /** Vacíos: los del encabezado del detalle. */
      colorEncabezado: color.optional(),
      colorTextoEncabezado: color.optional(),
      tamanoLetra: pt(6, 12, 8.5),
      titulos: z
        .object({
          documento: z.string().max(30).default('Documento ref.'),
          folio: z.string().max(20).default('Folio'),
          fecha: z.string().max(20).default('Fecha'),
          razon: z.string().max(30).default('Razón'),
        })
        .default({}),
      mostrarFecha: z.boolean().default(true),
      /** La columna «Razón»: sólo si alguna referencia la trae, siempre o nunca. */
      razon: z.enum(['si-hay', 'siempre', 'nunca']).default('si-hay'),
    })
    .default({}),
  totales: z
    .object({
      anchoMm: mm(45, 110, 60),
      borde: z.enum(['ninguno', 'linea', 'recuadro']).default('linea'),
      fondo: z.boolean().default(false),
      /** El total en una franja del color principal con texto blanco. */
      totalDestacado: z.boolean().default(false),
      mostrarEnLetras: z.boolean().default(true),
    })
    .default({}),
  /**
   * Bloques de texto libres: dónde van, en qué documentos (ninguno marcado = todos), un título
   * destacado opcional y el borde. Los textos de la primera versión (cuatro campos fijos y una nota
   * por tipo) se convierten al leerlos.
   */
  textos: z.preprocess(
    textosDesdeCamposFijos,
    z.object({ bloques: z.array(esquemaBloqueTexto).max(12).default([]) }).default({}),
  ),
  timbre: z
    .object({
      /** Acuse de recibo de la copia cedible: bajo el timbre o a su derecha. */
      /** Al lado por omisión: debajo ocupa unos 50 mm, unas 7 líneas de detalle menos. */
      acuse: z.enum(['debajo', 'al-lado']).default('al-lado'),
      bordeAcuse: borde.default('fino'),
    })
    .default({}),
});

export type PlantillaConfig = z.infer<typeof esquemaPlantillaConfig>;
export type PlantillaConfigEntrada = z.input<typeof esquemaPlantillaConfig>;

/**
 * Sube cuando cambia el HTML o el CSS de la plantilla: los PDF se rehacen y las capacidades se
 * vuelven a medir (3: plantillas configurables; 4: contorno del detalle, esquinas del recuadro,
 * color de líneas y descuento por línea; 5: bloques de texto; 6: formato de las referencias, timbre
 * a 2 cm del papel con leyendas de su ancho y detalle hasta el pie).
 */
export const PLANTILLA_VERSION = '6';

/** Valores de partida de cada base (sobre los valores por omisión del esquema). */
export const VALORES_BASE: Record<Base, PlantillaConfigEntrada> = {
  // La clásica llena la hoja con el detalle y sus columnas, como los formularios impresos.
  clasica: {
    base: 'clasica',
    detalle: { alto: 'hasta-pie', bordes: 'verticales', contorno: 'fino' },
  },
  compacta: {
    base: 'compacta',
    pagina: { margenMm: 8, tamanoBase: 8, colorPrimario: '#334155' },
    logo: { altoMm: 14, posicion: 'izquierda' },
    encabezado: { tamanoNombre: 12, tamanoGiro: 8, tamanoDatos: 8 },
    receptor: { diseno: 'dos-columnas', borde: 'fino' },
    detalle: { tamanoLetra: 8, bordes: 'horizontales' },
    referencias: { tamanoLetra: 7.5 },
    totales: { anchoMm: 55 },
  },
  destacada: {
    base: 'destacada',
    pagina: { colorPrimario: '#0b4f8a', colorSuave: '#eef4fa' },
    logo: { altoMm: 18, posicion: 'izquierda' },
    encabezado: { tamanoNombre: 16 },
    receptor: { diseno: 'bloque', borde: 'ninguno', fondo: true },
    detalle: { filasAlternas: true, bordes: 'ninguno', contorno: 'redondeado' },
    referencias: { contorno: 'redondeado', bordes: 'ninguno' },
    totales: { anchoMm: 70, fondo: true, totalDestacado: true, borde: 'ninguno' },
    timbre: { bordeAcuse: 'redondeado' },
  },
};

export function configDeBase(base: Base): PlantillaConfig {
  return esquemaPlantillaConfig.parse(VALORES_BASE[base]);
}

/**
 * La configuración de la versión 1 era plana (`papel`, `colorPrimario`, `logoDataUrl`,
 * `mostrar…`, `pie`, `condiciones`): se traslada a sus secciones.
 */
function desdeVersion1(v: Record<string, unknown>): PlantillaConfigEntrada {
  const si = (k: string) => (typeof v[k] === 'boolean' ? (v[k] as boolean) : undefined);
  const txt = (k: string) => (typeof v[k] === 'string' && v[k] ? (v[k] as string) : undefined);
  return {
    base: 'clasica',
    pagina: {
      ...(v.papel === 'carta' || v.papel === 'oficio' ? { papel: v.papel } : {}),
      ...(txt('colorPrimario') ? { colorPrimario: txt('colorPrimario') } : {}),
    },
    logo: txt('logoDataUrl') ? { dataUrl: txt('logoDataUrl') } : {},
    receptor: si('mostrarContacto') === undefined ? {} : { mostrarContacto: si('mostrarContacto') },
    detalle: {
      ...(si('mostrarCodigo') === undefined ? {} : { mostrarCodigo: si('mostrarCodigo') }),
      ...(si('mostrarUnidad') === undefined ? {} : { mostrarUnidad: si('mostrarUnidad') }),
    },
    totales:
      si('mostrarTotalEnLetras') === undefined
        ? {}
        : { mostrarEnLetras: si('mostrarTotalEnLetras') },
    textos: { condiciones: txt('condiciones'), pie: txt('pie') }, // se convierten a bloques
  };
}

function esVersion1(v: unknown): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === 'object' &&
    !('pagina' in v) &&
    ['papel', 'colorPrimario', 'logoDataUrl', 'mostrarCodigo', 'pie'].some((k) => k in v)
  );
}

/**
 * Configuración completa desde lo guardado (v1, v2 parcial o nada); nada o lo inválido es la
 * clásica. A una configuración guardada le faltan las opciones nuevas: toman el valor del esquema,
 * así un PDF ya emitido no cambia de aspecto más que lo necesario.
 */
export function plantillaConfigDesde(valor: unknown): PlantillaConfig {
  if (valor === null || valor === undefined) return configDeBase('clasica');
  const entrada = esVersion1(valor) ? desdeVersion1(valor) : (valor ?? {});
  const resultado = esquemaPlantillaConfig.safeParse(entrada);
  return resultado.success ? resultado.data : configDeBase('clasica');
}
