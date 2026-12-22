import { esTipoDte, validarRut } from '@emite-dte/shared';
import { z } from 'zod';

const rut = z.string().refine(validarRut, 'RUT inválido');
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

export const esquemaReceptor = z.object({
  rut,
  razonSocial: z.string().min(1).max(100),
  giro: z.string().max(40).optional(),
  direccion: z.string().max(70).optional(),
  comuna: z.string().max(20).optional(),
  ciudad: z.string().max(20).optional(),
  contacto: z.string().max(80).optional(),
  correo: z.string().email().max(80).optional(),
});

/** Receptor por RUT: se toma del catálogo de empresas (dirección principal o `direccionId`). */
export const esquemaReceptorPorRut = z.object({
  rut,
  direccionId: z.string().uuid().optional(),
  contacto: z.string().max(80).optional(),
});

/**
 * Línea del documento. Con `productoId` o `productoCodigo` lo que falte (nombre, descripción,
 * unidad, precio, exento) sale del catálogo; sin producto, nombre y precio son obligatorios.
 */
export const esquemaItem = z
  .object({
    productoId: z.string().uuid().optional(),
    productoCodigo: z.string().max(35).optional(),
    codigo: z.string().max(35).optional(),
    nombre: z.string().min(1).max(80).optional(),
    descripcion: z.string().max(1000).optional(),
    cantidad: z.number().positive(),
    unidad: z.string().max(4).optional(),
    precioUnitario: z.number().nonnegative().optional(),
    descuentoPorcentaje: z.number().min(0).max(100).optional(),
    descuentoMonto: z.number().nonnegative().optional(),
    exento: z.boolean().optional(),
  })
  .refine(
    (i) => i.productoId || i.productoCodigo || (i.nombre && i.precioUnitario !== undefined),
    'Sin producto del catálogo, la línea necesita nombre y precioUnitario',
  );

export const esquemaReferencia = z.object({
  tipoDocumento: z.string().min(1).max(3),
  folio: z.string().min(1).max(18),
  fecha,
  codigo: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  razon: z.string().max(90).optional(),
});

/** «Diferido» o «Sin Dato»: dato del traslado que no se conoce al emitir (Res. Ex. SII 144/2026). */
const marcaSinDato = z.enum(['Diferido', 'Sin Dato']);

/**
 * Datos del traslado de la guía o factura que ampara el traslado de bienes (Res. Ex. SII N° 144
 * de 2026). En la guía con despacho del emisor (TipoDespacho 2, 3 o sin informar) son obligatorios
 * al emitir: patente, RUT del transportista, RUT y nombre del chofer y fecha de salida; cada uno
 * acepta «Diferido» o «Sin Dato». El destino, si no viene, es la dirección del receptor.
 */
export const esquemaTransporte = z
  .object({
    patente: z.string().trim().min(1).max(8).optional(),
    patenteCarro: z.string().trim().min(1).max(8).optional(),
    rutTransportista: z.union([marcaSinDato, rut]).optional(),
    rutChofer: z.union([marcaSinDato, rut]).optional(),
    nombreChofer: z.string().trim().min(1).max(30).optional(),
    direccionDestino: z.string().trim().min(1).max(70).optional(),
    comunaDestino: z.string().trim().min(1).max(20).optional(),
    ciudadDestino: z.string().trim().min(1).max(20).optional(),
    fechaSalida: z.union([marcaSinDato, fecha]).optional(),
    horaSalida: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Formato HH:MM')
      .optional(),
    fechaLlegada: fecha.optional(),
  })
  .strict();

export type DatosTransporteEntrada = z.infer<typeof esquemaTransporte>;

export const esquemaDte = z.object({
  emisorId: z.string().uuid(),
  tipoDte: z.number().int().refine(esTipoDte, 'Tipo de DTE no soportado'),
  fechaEmision: fecha.optional(),
  fechaVencimiento: fecha.optional(),
  formaPago: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  /** Completo (se crea o actualiza la empresa en el catálogo) o sólo `{ rut }` del catálogo. */
  receptor: z.union([esquemaReceptor, esquemaReceptorPorRut]),
  items: z.array(esquemaItem).min(1).max(60),
  referencias: z.array(esquemaReferencia).max(40).optional(),
  descuentoGlobalPorcentaje: z.number().min(0).max(100).optional(),
  guia: z
    .object({
      indTraslado: z.number().int().min(1).max(9),
      tipoDespacho: z.number().int().min(1).max(3).optional(),
    })
    .optional(),
  transporte: esquemaTransporte.optional(),
  observaciones: z.string().max(2000).optional(),
  /**
   * Sólo en una nota de crédito (61): es por devolución y, al emitirse, las líneas con productos que
   * llevan inventario vuelven al stock (hasta lo vendido en los documentos citados).
   */
  devolucionStock: z.boolean().optional(),
  /** true: crear y emitir en la misma llamada. */
  emitir: z.boolean().default(false),
});

export type DatosDte = z.infer<typeof esquemaDte>;

/**
 * Edición de un borrador (PATCH). Lo que viene reemplaza; lo que no viene se conserva; `null`
 * limpia un campo opcional. `items` y `referencias`, si vienen, reemplazan la lista completa. Los
 * totales se recalculan siempre en el servidor. Campos desconocidos (como `emitir`) son un error:
 * emitir es `POST /dtes/{id}/emitir`.
 */
export const esquemaEdicion = z
  .object({
    /** Si viene, debe ser el emisor del borrador (un borrador no cambia de emisor). */
    emisorId: z.string().uuid().optional(),
    tipoDte: esquemaDte.shape.tipoDte.optional(),
    fechaEmision: fecha.optional(),
    fechaVencimiento: fecha.nullable().optional(),
    formaPago: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    receptor: esquemaDte.shape.receptor.optional(),
    items: z.array(esquemaItem).min(1).max(60).optional(),
    referencias: z.array(esquemaReferencia).max(40).optional(),
    descuentoGlobalPorcentaje: z.number().min(0).max(100).nullable().optional(),
    guia: esquemaDte.shape.guia.unwrap().nullable().optional(),
    /** Reemplaza el bloque completo; `null` lo quita. */
    transporte: esquemaTransporte.nullable().optional(),
    observaciones: z.string().max(2000).nullable().optional(),
    devolucionStock: z.boolean().optional(),
  })
  .strict();

export type DatosEdicion = z.infer<typeof esquemaEdicion>;

export const esquemaDescarte = z.object({
  /** Por qué no se emitirá; queda en el historial. */
  motivo: z.string().trim().max(500).optional(),
});

export const esquemaCorreo = z.object({
  para: z.array(z.string().trim().email().max(80)).min(1).max(10).optional(),
});

export const esquemaFiltroDtes = z.object({
  emisorId: z.string().uuid().optional(),
  tipo: z.coerce.number().int().optional(),
  estado: z
    .string()
    .regex(/^[a-z_]+(,[a-z_]+)*$/)
    .optional(),
  receptor_id: z.string().uuid().optional(),
  /** `propio` (emitidos aquí) o `SISTEMA_ANTERIOR` (historial importado). */
  origen: z.enum(['propio', 'SISTEMA_ANTERIOR', 'SII_GRATUITO', 'otro']).optional(),
  /** RUT o parte de la razón social del receptor. */
  q: z.string().trim().max(100).optional(),
  folio: z.coerce.number().int().positive().optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  /** Mes de emisión (AAAA-MM), atajo de `desde`/`hasta`. */
  periodo: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  monto_min: z.coerce.number().optional(),
  monto_max: z.coerce.number().optional(),
  /** Código o parte del nombre de un producto en las líneas. */
  producto: z.string().trim().min(1).max(80).optional(),
  /** Usuario o API key que lo creó. */
  creado_por: z.string().max(100).optional(),
  /** `si`: ya se envió por correo al receptor; `no`: todavía no. */
  correo: z.enum(['si', 'no']).optional(),
  forma_pago: z.coerce.number().int().min(1).max(3).optional(),
  vence_desde: fecha.optional(),
  vence_hasta: fecha.optional(),
  /** Referencias: tipo (`801`, `COT`, `HES`, `61`…) y folio. */
  ref_tipo: z.string().trim().min(1).max(3).optional(),
  ref_folio: z.string().trim().min(1).max(18).optional(),
  cotizacion_id: z.string().uuid().optional(),
  orden: z
    .enum(['fecha', 'folio', 'tipo', 'receptor', 'total', 'estado', 'creado', 'vencimiento'])
    .default('fecha'),
  direccion: z.enum(['asc', 'desc']).default('desc'),
});

export type FiltroDtes = z.infer<typeof esquemaFiltroDtes>;

export const esquemaGuiasPorFacturar = z.object({
  emisorId: z.string().uuid(),
  receptor_id: z.string().uuid(),
});
