import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { ALCANCES_API_KEY } from '../auth/contexto';
import { esquemaPlantillaConfig } from '../documentos/plantilla-config';
import { esquemaTransporte } from '../dtes/dtes.schemas';
import { EVENTOS_WEBHOOK } from '../webhooks/webhooks.core';

extendZodWithOpenApi(z);

/**
 * Esquemas de las respuestas, para el documento OpenAPI. Describen lo que la API serializa: los
 * montos BigInt salen como número, las fechas como texto ISO 8601 (las de día, a medianoche UTC) y
 * los Decimal de Prisma como número cuando el servicio los convierte. Un campo nuevo en una
 * respuesta va aquí también (la prueba local de punta a punta los compara con respuestas reales).
 */

const uuid = z.string().uuid();
const instante = z.string().datetime().openapi({ example: '2026-10-20T22:36:55.537Z' });
const dia = z
  .string()
  .datetime()
  .openapi({ description: 'Fecha de día a medianoche UTC', example: '2026-10-20T00:00:00.000Z' });
const nulo = <T extends z.ZodTypeAny>(t: T) => t.nullable();
const actor = z.enum(['usuario', 'api_key', 'sistema']);
const estadoDte = z.enum([
  'borrador',
  'emitido',
  'enviado_sii',
  'aceptado',
  'aceptado_reparos',
  'rechazado',
  'folio_anulado',
  'anulado',
  'importado',
  'descartado',
]);
const origenDte = z.enum(['propio', 'SISTEMA_ANTERIOR', 'SII_GRATUITO', 'otro']);
const estadoEnvio = z.enum([
  'pendiente',
  'enviado',
  'EPR',
  'RPR',
  'RCT',
  'RCH',
  'RSC',
  'RFR',
  'RCR',
  'error_red',
]);

export const ErrorApi = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: 'DTE_INMUTABLE' }),
      message: z.string(),
      details: z.array(z.string()).optional(),
    }),
  })
  .openapi('Error', { description: 'Formato único de error; `code` es estable.' });

export const Encolado = z.object({ encolado: z.literal(true) }).openapi('Encolado');

export function pagina<T extends z.ZodTypeAny>(item: T, nombre: string) {
  return z
    .object({
      data: z.array(item),
      next_cursor: nulo(uuid).openapi({
        description: 'Pasar como `cursor` para la página siguiente',
      }),
    })
    .openapi(nombre);
}

export const Salud = z
  .object({
    ok: z.boolean(),
    nombre: z.literal('emite-dte'),
    ambiente: z.enum(['dev', 'certificacion', 'produccion']),
    sha: z.string(),
    hora: instante,
  })
  .openapi('Salud');

// --- Autenticación ---

const rol = z.enum(['admin', 'emisor', 'consulta']);

export const Usuario = z
  .object({
    id: uuid,
    email: z.string().email(),
    nombre: z.string(),
    rol,
    activo: z.boolean(),
    debeCambiarClave: z.boolean(),
    bloqueadoHasta: nulo(instante),
    ultimoAcceso: nulo(instante),
    createdAt: instante,
    rolId: nulo(uuid).optional().openapi({
      description: 'ADR-033: rol de la matriz; null = el rol base equivalente a `rol`',
    }),
    rolNombre: z.string().optional(),
    emisorIds: z
      .array(uuid)
      .nullable()
      .optional()
      .openapi({ description: 'Empresas que puede ver; null = todas' }),
  })
  .openapi('Usuario');

export const Rol = z
  .object({
    id: uuid,
    clave: z.string().nullable(),
    nombre: z.string(),
    descripcion: z.string(),
    todo: z.boolean(),
    permisos: z.array(z.string()),
    base: z.boolean().openapi({ description: 'Viene con la instalación y no se edita' }),
    usuarios: z.number().int(),
  })
  .openapi('Rol');

export const Sesion = z
  .object({ usuario: Usuario, expiraEn: instante })
  .openapi('Sesion', { description: 'Además deja la cookie `emite_sesion` (HttpOnly).' });

const alcance = z.enum(['admin', ...ALCANCES_API_KEY]);

export const Yo = z
  .discriminatedUnion('tipo', [
    z.object({
      tipo: z.literal('usuario'),
      usuario: z.object({
        id: uuid,
        email: z.string(),
        nombre: z.string(),
        rol,
        rolNombre: z.string().optional(),
      }),
      debeCambiarClave: z.boolean(),
      alcances: z.array(alcance),
      permisos: z
        .object({ todo: z.boolean(), lista: z.array(z.string()) })
        .openapi({ description: 'ADR-033: permisos por área y acción de su rol («área:acción»)' }),
      emisores: z
        .array(uuid)
        .nullable()
        .openapi({ description: 'Empresas que puede ver; null = todas las de la instalación' }),
      conector: z.boolean().openapi({
        description: 'Admin con conector configurado (`CONECTOR_URL`): la UI muestra «Conector»',
      }),
    }),
    z.object({
      tipo: z.literal('api_key'),
      apiKey: z.object({ id: uuid, nombre: z.string(), emisorId: uuid }),
      alcances: z.array(alcance),
      permisos: z.object({ todo: z.boolean(), lista: z.array(z.string()) }),
    }),
    z.object({ tipo: z.literal('admin'), alcances: z.array(alcance) }),
  ])
  .openapi('Yo');

export const EstadoPuestaEnMarcha = z
  .object({
    ambiente: z.enum(['dev', 'certificacion', 'produccion']),
    necesitaAdministrador: z.boolean(),
  })
  .openapi('EstadoPuestaEnMarcha');

export const PasosPuestaEnMarcha = z
  .object({
    emisores: z.array(
      z.object({
        id: uuid,
        rut: z.string(),
        razonSocial: z.string(),
        ambiente: z.enum(['certificacion', 'produccion']),
        certificado: nulo(z.object({ nombreTitular: z.string(), vigenteHasta: instante })),
        tiposConCaf: z.array(z.number().int()),
        plantillaGuardada: z.boolean(),
      }),
    ),
  })
  .openapi('PasosPuestaEnMarcha');

export const UsuarioCreado = z
  .object({ usuario: Usuario, claveTemporal: z.string() })
  .openapi('UsuarioCreado', { description: 'La contraseña temporal se muestra sólo aquí.' });

export const ClaveTemporal = z.object({ claveTemporal: z.string() }).openapi('ClaveTemporal');

export const RecuperacionDisponible = z
  .object({ disponible: z.boolean() })
  .openapi('RecuperacionDisponible');

export const SolicitudRecuperacion = z
  .object({ mensaje: z.string() })
  .openapi('SolicitudRecuperacion');

export const Ok = z.object({ ok: z.literal(true) }).openapi('Ok');

const origenCorreo = z.enum(['app', 'env', 'ninguno']);

export const EstadoCorreoSalida = z
  .object({
    origen: origenCorreo,
    app: nulo(
      z.object({
        activo: z.boolean(),
        host: z.string(),
        puerto: z.number().int(),
        seguridad: z.enum(['auto', 'ssl', 'starttls']),
        usuario: nulo(z.string()),
        tieneClave: z.boolean(),
        remitente: z.string(),
        nombreRemitente: nulo(z.string()),
        avisosPara: z.array(z.string()),
        verificadoEn: nulo(instante),
        ultimoError: nulo(z.string()),
        actualizadoPor: nulo(z.string()),
        updatedAt: instante,
      }),
    ),
    env: z.object({
      configurado: z.boolean(),
      host: nulo(z.string()),
      puerto: z.number().int(),
      remitente: nulo(z.string()),
      avisosPara: z.array(z.string()),
    }),
    recuperacion: z.object({ disponible: z.boolean(), motivo: nulo(z.string()) }),
    cifrado: z.boolean(),
  })
  .openapi('EstadoCorreoSalida');

export const PruebaCorreo = z
  .object({
    enviado: z.boolean(),
    para: z.string().optional(),
    error: z.string().optional(),
    origen: origenCorreo,
  })
  .openapi('PruebaCorreo');

export const ApiKey = z
  .object({
    id: uuid,
    emisorId: uuid,
    nombre: z.string(),
    prefijo: z.string().openapi({ example: 'edte_3kQ9' }),
    alcances: z.array(z.string()).openapi({
      description: 'Alcances antiguos o permisos de la matriz «área:acción» (ADR-033)',
    }),
    activo: z.boolean(),
    ultimoUsoEn: nulo(instante),
    ultimoUsoIp: nulo(z.string()),
    creadaPorId: nulo(uuid),
    revocadaEn: nulo(instante),
    createdAt: instante,
  })
  .openapi('ApiKey');

export const ApiKeyCreada = z
  .object({ apiKey: ApiKey, clave: z.string().openapi({ example: 'edte_…' }) })
  .openapi('ApiKeyCreada', { description: 'La clave completa se muestra sólo aquí.' });

// --- Emisores, certificados, folios, plantilla ---

export const Emisor = z
  .object({
    id: uuid,
    rut: z.string().openapi({ example: '76000000-0' }),
    razonSocial: z.string(),
    giro: z.string(),
    actecos: z.array(z.number().int()),
    direccion: z.string(),
    comuna: z.string(),
    ciudad: z.string(),
    telefono: nulo(z.string()),
    email: nulo(z.string()),
    oficinaSii: nulo(z.string()),
    nroResolucion: z.number().int(),
    fechaResolucion: nulo(dia),
    casillaIntercambio: nulo(z.string()),
    logoPath: nulo(z.string()),
    ambiente: z.enum(['certificacion', 'produccion']),
    plantillaConfig: nulo(z.record(z.unknown())).openapi({
      description:
        'Configuración anterior a ADR-021 (se conserva); las plantillas están en /plantillas',
    }),
    plantillaPredeterminadaId: nulo(uuid),
    plantillasPorTipo: z.record(uuid),
    configIva: z
      .object({
        diaPago: z.union([z.literal(12), z.literal(20)]).optional(),
        ppmTasa: nulo(z.number()).optional(),
        remanenteInicial: nulo(
          z.object({ periodo: z.string(), monto: z.number().int() }),
        ).optional(),
      })
      .openapi({ description: 'IVA del F29 (ADR-024); vacío mientras no se configure' }),
    condicionesCotizacion: nulo(z.string()).openapi({
      description: 'Condiciones que una cotización nueva propone por omisión',
    }),
    vigenciaCotizacionDias: nulo(z.number().int()).openapi({
      description: 'Días de vigencia que una cotización nueva propone (sin esto, 30)',
    }),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('Emisor');

export const Certificado = z
  .object({
    id: uuid,
    rutTitular: z.string(),
    nombreTitular: z.string(),
    vigenteDesde: instante,
    vigenteHasta: instante,
    activo: z.boolean(),
  })
  .openapi('Certificado', { description: 'El PFX y su clave nunca salen de la API.' });

export const Caf = z
  .object({
    id: uuid,
    tipoDte: z.number().int(),
    folioDesde: z.number().int(),
    folioHasta: z.number().int(),
    folioSiguiente: z.number().int(),
    disponibles: z.number().int(),
    fechaAutorizacion: dia,
    venceEl: dia,
    vencido: z.boolean(),
    estado: z.enum(['activo', 'agotado', 'anulado']),
  })
  .openapi('Caf', {
    description:
      'El SII rechaza los documentos firmados más de 6 meses después de la autorización del CAF: `vencido` lo marca y `disponibles` pasa a 0.',
  });

export const ResumenFolios = z
  .object({ tipoDte: z.number().int(), disponibles: z.number().int(), cafs: z.array(Caf) })
  .openapi('ResumenFolios');

const VecinoFolio = z.object({ folio: z.number().int(), fecha: dia.nullable() }).nullable();

export const ContinuidadFolios = z
  .object({
    tipoDte: z.number().int(),
    desde: z.number().int(),
    hasta: z.number().int().nullable(),
    usados: z.number().int(),
    anulados: z.number().int(),
    sinExplicar: z.number().int(),
    huecos: z.array(
      z.object({
        desde: z.number().int(),
        hasta: z.number().int(),
        cantidad: z.number().int(),
        estado: z.enum(['sin_explicar', 'anulado', 'asignado_sin_documento']),
        anulacion: z
          .object({ loteId: uuid, fechaAnulacionSii: dia.nullable(), motivo: z.string() })
          .nullable(),
        anterior: VecinoFolio,
        siguiente: VecinoFolio,
      }),
    ),
  })
  .openapi('ContinuidadFolios', {
    description:
      'Folios sin documento entre `desde` y el último usado o anulado de un tipo, agrupados en rangos.',
  });

export const AnulacionRegistrada = z
  .object({ loteId: uuid, cantidad: z.number().int() })
  .openapi('AnulacionRegistrada');

export const PlantillaConfig = esquemaPlantillaConfig.openapi('PlantillaConfig');

export const Capacidad = z
  .object({
    carta: z
      .number()
      .int()
      .openapi({ description: 'Líneas de detalle que caben en una hoja carta' }),
    oficio: z.number().int(),
    version: z.string().openapi({ description: 'Versión del HTML con que se midió' }),
  })
  .openapi('CapacidadPlantilla');

export const Plantilla = z
  .object({
    id: uuid,
    emisorId: uuid,
    nombre: z.string(),
    config: PlantillaConfig,
    capacidad: nulo(Capacidad).openapi({
      description: 'null si no se pudo medir (sin Gotenberg): la emisión no se limita',
    }),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('Plantilla');

export const Estimacion = z
  .object({
    plantilla: nulo(z.object({ id: uuid, nombre: z.string() })).openapi({
      description: 'La plantilla con que se imprimirá ese tipo de documento',
    }),
    papel: z.enum(['carta', 'oficio']),
    ocupa: z
      .number()
      .int()
      .openapi({ description: 'Líneas simples de detalle que ocupa el documento' }),
    capacidad: nulo(z.object({ carta: z.number().int(), oficio: z.number().int() })).openapi({
      description: 'null sin medición vigente: la emisión no se limita',
    }),
    cabe: nulo(z.boolean()),
  })
  .openapi('Estimacion');

export const PlantillasEmisor = z
  .object({
    emisorId: uuid,
    predeterminadaId: uuid,
    porTipo: z.record(uuid).openapi({ description: 'Tipo de documento → plantilla' }),
    plantillas: z.array(Plantilla),
  })
  .openapi('PlantillasEmisor');

// --- Catálogos ---

const direccion = z.object({
  id: uuid,
  empresaId: uuid,
  direccion: z.string(),
  comuna: z.string(),
  ciudad: z.string(),
  esPrincipal: z.boolean(),
});

const contacto = z.object({
  id: uuid,
  empresaId: uuid,
  nombre: z.string(),
  email: nulo(z.string()),
  telefono: nulo(z.string()),
  cargo: nulo(z.string()),
});

export const Empresa = z
  .object({
    id: uuid,
    emisorId: uuid,
    rut: nulo(z.string()).openapi({ description: 'Null sólo en un proveedor extranjero' }),
    idExtranjero: nulo(z.string()).openapi({
      description: 'Identificación tributaria de un proveedor extranjero sin RUT',
    }),
    razonSocial: z.string(),
    giro: nulo(z.string()),
    esCliente: z.boolean(),
    esProveedor: z.boolean(),
    tipoCliente: z.enum(['empresa', 'consumidor_final']),
    codigoPais: z.string(),
    emailDte: nulo(z.string()).openapi({
      description:
        'El primer correo DTE activo (para integraciones de un solo correo); la lista está en `correosDte`',
    }),
    condicionPago: z.enum(['contado', 'credito']),
    diasCredito: z.number().int(),
    notas: nulo(z.string()),
    activo: z.boolean(),
    createdAt: instante,
    updatedAt: instante,
    direcciones: z.array(direccion),
    contactos: z.array(contacto),
    correosDte: z
      .array(
        z.object({
          id: uuid,
          empresaId: uuid,
          email: z.string(),
          origen: z.enum(['manual', 'csv', 'importacion', 'sii', 'documento']),
          activo: z.boolean(),
          createdAt: instante,
          updatedAt: instante,
        }),
      )
      .openapi({
        description: 'Correos a los que se envían los DTE; se envía a todos los activos',
      }),
  })
  .openapi('Empresa');

export const Producto = z
  .object({
    id: uuid,
    emisorId: uuid,
    codigo: z.string(),
    nombre: z.string(),
    descripcion: nulo(z.string()),
    tipo: z.enum(['bien', 'servicio']),
    unidad: z.string(),
    precioNeto: z.number().openapi({ description: 'Neto unitario; admite hasta 6 decimales' }),
    exento: z.boolean(),
    impuestoAdicionalCodigo: nulo(z.number().int()),
    categoria: nulo(z.string()),
    activo: z.boolean(),
    origen: z.enum(['manual', 'csv', 'historial']),
    fusionadoEnId: nulo(uuid).openapi({
      description: 'Producto que lo absorbió al fusionar; este queda inactivo',
    }),
    controlaStock: z.boolean().openapi({ description: 'Lleva inventario (sólo bienes)' }),
    stock: z.number().openapi({ description: 'Puede ser negativo: la emisión no espera al stock' }),
    costoPromedio: z
      .number()
      .openapi({ description: 'Costo promedio ponderado por unidad, en pesos' }),
    marca: nulo(z.string()),
    codigoBarras: nulo(z.string()).openapi({
      description: 'GTIN (EAN-8, UPC, EAN-13 o DUN-14): va al SII como segundo CdgItem',
    }),
    stockMinimo: nulo(z.number()).openapi({
      description: 'Bajo este stock aparece en «Por reponer»',
    }),
    proveedorPreferidoId: nulo(uuid),
    tieneFoto: z.boolean().openapi({ description: 'La foto se lee en `GET /productos/{id}/foto`' }),
    uso: z
      .object({
        documentos: z.number().int(),
        cantidad: z.number(),
        ultimaVez: nulo(dia),
        clientes: z.number().int(),
      })
      .optional()
      .openapi({
        description: 'En listados y detalle: documentos (sin borradores ni anulados) que lo citan',
      }),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('Producto');

export const GrupoDuplicados = z
  .object({
    motivo: z.enum(['nombre', 'codigo']),
    clave: z.string().openapi({ description: 'Nombre o código normalizado que comparten' }),
    productos: z.array(Producto),
  })
  .openapi('GrupoDuplicados');

export const CategoriaProductos = z
  .object({
    categoria: z.string(),
    productos: z.number().int().openapi({ description: 'Productos no fusionados que la usan' }),
  })
  .openapi('CategoriaProductos');

export const ResultadoFusion = z
  .object({
    destino: Producto,
    fusionados: z.number().int(),
    lineasReapuntadas: z.number().int(),
  })
  .openapi('ResultadoFusion');

export const ProductoDetalle = Producto.extend({
  movimientosInventario: z.number().int().openapi({
    description:
      'Movimientos de inventario que tiene. Con `controlaStock` o con alguno, `POST /productos/fusionar` lo rechaza como origen (`PRODUCTO_CON_INVENTARIO`)',
  }),
  precios: z.array(z.object({ precioNeto: z.number(), vigenteDesde: instante })),
}).openapi('ProductoDetalle', {
  description: 'Con el historial de precios, más reciente primero.',
});

export const ResultadoImportacion = z
  .object({
    filas: z.number().int(),
    creadas: z.number().int(),
    actualizadas: z.number().int(),
    fusionadas: z
      .number()
      .int()
      .optional()
      .openapi({ description: 'Sólo productos: filas absorbidas por `fusionar_en`' }),
    errores: z.array(z.object({ fila: z.number().int(), mensaje: z.string() })),
    simulado: z.boolean(),
  })
  .openapi('ResultadoImportacion');

export const DteSinXml = z
  .object({
    id: uuid,
    emisorId: uuid,
    ambiente: z.enum(['certificacion', 'produccion']),
    tipoDte: z.number().int(),
    folio: z.number().int(),
    fechaEmision: dia,
    receptorRut: z.string(),
    receptorRazonSocial: z.string(),
    montoExento: z.number().int(),
    montoNeto: z.number().int(),
    iva: z.number().int(),
    montoTotal: z.number().int(),
    fuente: z.string().openapi({ example: 'RCV' }),
    etiqueta: z.string().openapi({ example: 'Sistema anterior' }),
    datosFuente: z
      .record(z.string())
      .openapi({ description: 'La fila del registro tal como vino' }),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    createdAt: instante,
  })
  .openapi('DteSinXml');

export const ResultadoImportacionSinXml = z
  .object({
    simulado: z.boolean(),
    archivos: z.array(
      z.object({
        nombre: z.string(),
        documentos: z.number().int(),
        omitidas: z.number().int().openapi({ description: 'Boletas y resúmenes' }),
        errores: z.array(z.object({ linea: z.number().int(), motivo: z.string() })),
      }),
    ),
    nuevos: z.number().int(),
    yaConXml: z.number().int(),
    yaSinXml: z.number().int(),
    duplicados: z.number().int(),
    porTipo: z.record(
      z.object({ nuevos: z.number().int(), desde: z.number().int(), hasta: z.number().int() }),
    ),
    avisos: z.array(z.string()),
  })
  .openapi('ResultadoImportacionSinXml');

export const ResultadoImportacionDte = z
  .object({
    archivo: z.string(),
    simulado: z.boolean(),
    documentos: z.array(
      z.object({
        archivo: z.string().openapi({ description: 'Archivo o entrada del ZIP' }),
        tipoDte: nulo(z.number().int()),
        folio: nulo(z.number().int()),
        fechaEmision: nulo(z.string()),
        receptor: nulo(z.object({ rut: z.string(), razonSocial: z.string() })),
        montoTotal: nulo(z.number().int()),
        ambiente: nulo(z.enum(['certificacion', 'produccion'])),
        sobre: nulo(z.enum(['sii', 'cliente'])),
        origen: nulo(z.enum(['SISTEMA_ANTERIOR', 'SII_GRATUITO', 'otro'])).openapi({
          description: 'El sistema gratuito del SII se reconoce por el ID del documento (MiPE…)',
        }),
        resultado: z.enum(['importado', 'ya_importado', 'error']).openapi({
          description: 'Con `simulado`, `importado` significa que se importaría',
        }),
        dteId: nulo(uuid),
        sobreAgregado: z.boolean(),
        catalogo: z.object({
          empresa: nulo(z.enum(['creada', 'actualizada', 'sin_cambios'])),
          productosCreados: z.array(z.string()),
          productosActualizados: z.array(z.string()),
        }),
        errores: z.array(z.string()),
        advertencias: z.array(z.string()),
      }),
    ),
    errores: z.array(z.object({ archivo: z.string(), mensaje: z.string() })),
    resumen: z.object({
      documentos: z.number().int(),
      importados: z.number().int(),
      yaImportados: z.number().int(),
      conError: z.number().int(),
      empresasCreadas: z.number().int(),
      empresasActualizadas: z.number().int(),
      productosCreados: z.number().int(),
      productosActualizados: z.number().int(),
    }),
  })
  .openapi('ResultadoImportacionDte');

// --- Portal del SII ---

export const UnidadSii = z
  .object({ comuna: z.string(), unidad: nulo(z.string()) })
  .openapi('UnidadSii');

export const ConsultaEmisorSii = z
  .object({
    contribuyente: z.object({
      rut: z.string(),
      razonSocial: z.string(),
      giro: z.string(),
      actecos: z.array(z.number().int()),
      direccion: z.string(),
      comuna: z.string(),
      ciudad: z.string(),
      nroResolucion: nulo(z.number().int()),
      fechaResolucion: nulo(z.string()),
    }),
    autorizado: nulo(
      z.object({
        rut: z.string(),
        razonSocial: z.string(),
        nroResolucion: nulo(z.number().int()),
        fechaResolucion: nulo(z.string()),
        correoIntercambio: nulo(z.string()),
      }),
    ),
    certificado: z.object({
      rutTitular: z.string(),
      nombreTitular: z.string(),
      vigenteDesde: instante,
      vigenteHasta: instante,
    }),
    emisorExistenteId: nulo(uuid),
  })
  .openapi('ConsultaEmisorSii');

export const DatosContribuyente = z
  .object({
    rut: z.string(),
    empresaId: uuid.nullable(),
    razonSocial: z.string().nullable(),
    giro: z.string().nullable(),
    actecos: z.array(z.number().int()),
    direccion: z.string().nullable(),
    comuna: z.string().nullable(),
    ciudad: z.string().nullable(),
    correoIntercambio: z.string().nullable(),
    fuentes: z.array(
      z.object({
        fuente: z.enum(['empresa', 'recibido', 'emitido', 'sii', 'agente', 'externo']),
        referencia: z.string(),
        enlaces: z.array(z.object({ url: z.string(), campos: z.array(z.string()) })).optional(),
      }),
    ),
    avisos: z.array(z.string()),
    externoDisponible: z.boolean(),
    externoMotivo: nulo(z.string()).openapi({
      description: 'Por qué no hay búsqueda web: sin clave, apagada o con el límite alcanzado',
    }),
  })
  .openapi('DatosContribuyente');

const contadoresTarea = z.object({
  tramos: z.number().int(),
  documentos: z.number().int(),
  importados: z.number().int(),
  yaImportados: z.number().int(),
  conError: z.number().int(),
});

export const TareaSii = z
  .object({
    id: uuid,
    emisorId: uuid,
    tipo: z.enum(['respaldo', 'casillas', 'registro', 'timbraje', 'anulacion']),
    estado: z.enum(['pendiente', 'en_curso', 'completada', 'error']),
    parametros: z.record(z.unknown()),
    avance: z.object({
      etapa: z.enum(['emitidos', 'recibidos', 'casillas', 'registro']).optional(),
      emitidos: contadoresTarea.optional(),
      recibidos: contadoresTarea.optional(),
      casillas: z
        .object({
          clientes: z.number().int(),
          consultados: z.number().int(),
          agregadas: z.number().int(),
          yaEstaban: z.number().int(),
          sinCasilla: z.number().int(),
          conError: z.number().int(),
        })
        .optional(),
      registro: z
        .object({
          meses: z.number().int(),
          mesesListos: z.number().int(),
          consultas: z.number().int(),
          conError: z.number().int(),
        })
        .optional(),
      timbraje: z
        .object({
          modo: z.enum(['solicitar', 'recuperar']),
          tipoDte: z.number().int(),
          pedidos: nulo(z.number().int()),
          otorgados: z.number().int(),
          cafs: z.array(
            z.object({ cafId: uuid, desde: z.number().int(), hasta: z.number().int() }),
          ),
        })
        .optional(),
      anulacion: z
        .object({
          tipoDte: z.number().int(),
          desde: z.number().int(),
          hasta: z.number().int(),
          anulados: z.number().int(),
          yaAnulados: z.number().int(),
          rechazados: z.number().int(),
        })
        .optional(),
    }),
    detalle: z.array(
      z.object({
        etapa: z.enum(['emitidos', 'recibidos', 'casillas', 'registro', 'timbraje', 'anulacion']),
        referencia: z.string(),
        mensaje: z.string(),
      }),
    ),
    errorCodigo: nulo(z.string()).openapi({ example: 'CAPTCHA' }),
    errorMensaje: nulo(z.string()),
    creadoPorTipo: actor,
    creadoPorId: nulo(z.string()),
    iniciadaEn: nulo(instante),
    terminadaEn: nulo(instante),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('TareaSii');

const tramo = z.object({ desde: z.number().int(), hasta: z.number().int() });

export const FoliosSii = z
  .object({
    tipoDte: z.number().int(),
    ambiente: z.enum(['certificacion', 'produccion']),
    tope: z.object({
      maxAutor: nulo(z.number().int()),
      foliosDisp: nulo(z.number().int()),
      sinTope: z.boolean(),
      bloqueado: z.boolean(),
    }),
    sinUsar: z.array(
      tramo.extend({
        cantidad: nulo(z.number().int()),
        fecha: nulo(dia),
        anulables: z.array(tramo),
        otroSistema: z.boolean(),
      }),
    ),
    anuladosSemestre: z.number().int(),
  })
  .openapi('FoliosSii');

// --- Recibidos ---

export const Recibido = z
  .object({
    id: uuid,
    emisorId: uuid,
    ambiente: z.enum(['certificacion', 'produccion']),
    origen: z.enum(['correo', 'sii']),
    rutEmisor: z.string(),
    razonSocialEmisor: z.string(),
    tipoDte: z.number().int(),
    folio: z.number().int(),
    fechaEmision: dia,
    montoNeto: z.number().int(),
    montoExento: z.number().int(),
    iva: z.number().int(),
    montoTotal: z.number().int(),
    xmlSha256: z.string(),
    firmaValida: z.boolean(),
    timbreValido: z.boolean(),
    errores: z.array(z.string()),
    recibidoEn: instante,
    plazoReclamo: dia,
    diasParaReclamar: z
      .number()
      .int()
      .openapi({ description: '0 = vence hoy; negativo = vencido' }),
    estado: z.enum(['pendiente', 'aceptado', 'reclamado']),
    estadoNota: nulo(z.string()),
    estadoEn: nulo(instante),
    estadoPorId: nulo(z.string()),
    correoMensajeId: nulo(z.string()),
    correoDe: nulo(z.string()),
    tieneAcuse: z.boolean(),
    acuseEnviadoEn: nulo(instante),
    acuseA: nulo(z.string()),
    acuseError: nulo(z.string()),
    siiAccion: nulo(z.enum(['ACD', 'ERM', 'RCD', 'RFP', 'RFT'])).openapi({
      description:
        'Última acción que el SII tiene registrada (hecha desde aquí o vista en sus eventos); con ella la decisión no se deshace',
    }),
    siiConsultadoEn: nulo(instante),
    proveedorId: nulo(uuid),
    ordenCompraId: nulo(uuid).openapi({ description: 'Orden de compra nuestra que cubre' }),
    fechaVencimiento: nulo(dia).openapi({
      description: 'Vencimiento del pago al proveedor; sin él, se cuenta desde la emisión',
    }),
    categoriaGasto: nulo(z.string()).openapi({ description: 'Para clasificar el egreso' }),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('Recibido');

// --- Documentos ---

const receptorSnapshot = z
  .object({
    rut: z.string(),
    razonSocial: z.string(),
    giro: z.string().optional(),
    direccion: z.string().optional(),
    comuna: z.string().optional(),
    ciudad: z.string().optional(),
    contacto: z.string().optional(),
    correo: z.string().optional(),
  })
  .openapi('ReceptorSnapshot', {
    description: 'Receptor tal como quedó en el documento (no cambia si se edita el catálogo).',
  });

const camposListado = {
  id: uuid,
  emisorId: uuid,
  ambiente: z.enum(['certificacion', 'produccion']),
  origen: origenDte.openapi({ description: '`propio` o el sistema del que se importó' }),
  tipoDte: z.number().int().openapi({ example: 33 }),
  folio: nulo(z.number().int()).openapi({ description: '`null` mientras es borrador' }),
  fechaEmision: dia,
  fechaVencimiento: nulo(dia),
  formaPago: z.number().int(),
  receptorId: nulo(uuid),
  receptorSnapshot,
  montoNeto: z.number().int(),
  montoExento: z.number().int(),
  iva: z.number().int(),
  montoTotal: z.number().int(),
  estado: estadoDte,
  estadoSii: nulo(z.string()).openapi({ example: 'EPR' }),
  estadoSiiDetalle: nulo(z.string()),
  trackId: nulo(z.string()),
  enviadoReceptorEn: nulo(instante),
  acuseReciboEn: nulo(instante).openapi({
    description:
      'Acuse de recibo del cliente según el Registro de Ventas del SII; null si no lo ha dado o el Registro del período no se ha cargado',
  }),
  reclamadoEn: nulo(instante).openapi({
    description: 'Reclamo del cliente según el Registro de Ventas del SII',
  }),
  createdAt: instante,
};

export const DteListado = z.object(camposListado).openapi('DteListado');

const item = z.object({
  id: uuid,
  dteId: uuid,
  nroLinea: z.number().int(),
  productoId: nulo(uuid),
  codigo: nulo(z.string()),
  nombre: z.string(),
  descripcion: nulo(z.string()),
  cantidad: z.number(),
  unidad: nulo(z.string()),
  precioUnitario: z.number(),
  descuentoPct: nulo(z.number()),
  descuentoMonto: nulo(z.number().int()),
  monto: z.number().int(),
  exento: z.boolean(),
});

const referencia = z.object({
  id: uuid,
  dteId: uuid,
  nroLinea: z.number().int(),
  tipoDocRef: z.string(),
  folioRef: z.string(),
  fechaRef: dia,
  codigoRef: nulo(z.number().int()),
  razon: nulo(z.string()),
});

export const Dte = z
  .object({
    ...camposListado,
    tasaIva: z.number(),
    descuentoGlobalPct: nulo(z.number()),
    descuentoGlobalMonto: nulo(z.number().int()),
    indTraslado: nulo(z.number().int()),
    tipoDespacho: nulo(z.number().int()),
    transporte: nulo(esquemaTransporte).openapi({
      description:
        'Datos del traslado (Res. Ex. SII 144/2026), con sus marcas «Diferido»/«Sin Dato»',
    }),
    xmlSha256: nulo(z.string()),
    pdfPath: nulo(z.string()),
    plantillaVersion: nulo(z.string()),
    /** Unidad del SII guardada al emitir; null en el historial importado. */
    oficinaSii: nulo(z.string()),
    cotizacionId: nulo(uuid).openapi({ description: 'Cotización desde la que se facturó' }),
    devuelveStock: z.boolean().openapi({
      description:
        'Nota de crédito por devolución: al emitirse, sus líneas con inventario vuelven al stock',
    }),
    cotizacion: nulo(z.object({ id: uuid, numero: z.number().int() })).openapi({
      description: 'Número de la cotización de origen, si la hay',
    }),
    observaciones: nulo(z.string()),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    updatedAt: instante,
    emitido: z.boolean(),
    tieneSobreSii: z.boolean(),
    tieneSobreCliente: z.boolean(),
    tieneTed: z.boolean(),
    items: z.array(item),
    referencias: z.array(referencia),
    envios: z.array(
      z.object({
        id: uuid,
        trackId: nulo(z.string()),
        estado: estadoEnvio,
        intentos: z.number().int(),
        ultimoError: nulo(z.string()),
        enviadoEn: nulo(instante),
        resueltoEn: nulo(instante),
        createdAt: instante,
        estadoDte: nulo(z.string()),
        glosa: nulo(z.string()),
      }),
    ),
  })
  .openapi('Dte', {
    description: 'Detalle sin los XML (van por `GET /dtes/{id}/xml`), con los envíos al SII.',
  });

export const DteEvento = z
  .object({
    id: uuid,
    dteId: uuid,
    tipo: z.string().openapi({ example: 'estado_sii' }),
    payload: z.record(z.unknown()).nullable(),
    actorTipo: actor,
    actorId: nulo(z.string()),
    ocurridoEn: instante,
  })
  .openapi('DteEvento');

const envioBase = {
  id: uuid,
  emisorId: uuid,
  ambiente: z.enum(['certificacion', 'produccion']),
  trackId: nulo(z.string()),
  estado: estadoEnvio,
  intentos: z.number().int(),
  ultimoError: nulo(z.string()),
  enviadoEn: nulo(instante),
  resueltoEn: nulo(instante),
  createdAt: instante,
};

export const EnvioListado = z
  .object({
    ...envioBase,
    dtes: z.array(z.object({ dteId: uuid, estadoDte: nulo(z.string()), glosa: nulo(z.string()) })),
  })
  .openapi('EnvioListado');

export const EnvioPendiente = z
  .object({
    dteId: uuid,
    emisorId: uuid,
    ambiente: z.enum(['certificacion', 'produccion']),
    tipoDte: z.number().int(),
    folio: z.number().int(),
    fechaEmision: dia,
    estado: z.enum(['emitido', 'enviado_sii']),
    receptor: nulo(z.string()),
    montoTotal: z.number().int(),
    emitidoEn: instante,
    envioId: nulo(uuid),
    envioEstado: nulo(estadoEnvio),
    trackId: nulo(z.string()),
    intentos: z.number().int(),
    ultimoError: nulo(z.string()),
    envioActualizadoEn: nulo(instante),
    envioEnCola: z.boolean().openapi({ description: 'Trabajo enviar_sii vivo en la cola' }),
    consultaEnCola: z
      .boolean()
      .openapi({ description: 'Trabajo consultar_estado vivo en la cola' }),
    avisadoEn: nulo(instante).openapi({ description: 'Último aviso por correo (más de 24 h)' }),
    horas: z.number().int().openapi({ description: 'Horas desde la emisión' }),
    atascado: z.boolean().openapi({
      description:
        'Sin trabajo vivo en la cola; el barrido del worker lo reencola a los 30 minutos si tiene menos de 7 días',
    }),
  })
  .openapi('EnvioPendiente');

export const Envio = z
  .object({
    ...envioBase,
    xmlEnvio: z.string().openapi({ description: 'Sobre EnvioDTE subido al SII' }),
    respuestaUpload: z.record(z.unknown()).nullable(),
    respuestaEstado: z.record(z.unknown()).nullable(),
    proximoIntentoEn: nulo(instante),
    updatedAt: instante,
    dtes: z.array(
      z.object({
        envioId: uuid,
        dteId: uuid,
        estadoDte: nulo(z.string()),
        glosa: nulo(z.string()),
      }),
    ),
  })
  .openapi('Envio', { description: 'Con las respuestas crudas del SII.' });

// --- Webhooks ---

export const Webhook = z
  .object({
    id: uuid,
    emisorId: uuid,
    url: z.string().url(),
    descripcion: nulo(z.string()),
    eventos: z.array(z.enum(EVENTOS_WEBHOOK)),
    activo: z.boolean(),
    creadoPorId: nulo(z.string()),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('Webhook');

export const WebhookCreado = z
  .object({ webhook: Webhook, secreto: z.string().openapi({ example: 'whsec_…' }) })
  .openapi('WebhookCreado', { description: 'El secreto de firma se muestra sólo aquí.' });

export const SecretoWebhook = z.object({ secreto: z.string() }).openapi('SecretoWebhook');

export const WebhookEntrega = z
  .object({
    id: uuid.openapi({ description: 'También es el header `webhook-id`' }),
    webhookId: uuid,
    evento: z.string(),
    dteId: nulo(uuid),
    cuerpo: z.string().openapi({ description: 'JSON enviado, idéntico en cada intento' }),
    estado: z.enum(['pendiente', 'entregada', 'fallida']),
    intentos: z.number().int(),
    proximoIntentoEn: instante,
    ultimoStatus: nulo(z.number().int()),
    ultimoError: nulo(z.string()),
    ultimaRespuesta: nulo(z.string()).openapi({ description: 'Primeros 1000 bytes' }),
    entregadaEn: nulo(instante),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('WebhookEntrega');

const estadoCotizacion = z.enum([
  'borrador',
  'enviada',
  'aceptada',
  'rechazada',
  'vencida',
  'facturada',
  'anulada',
]);

/** Cuerpo de cada entrega de webhook (lo recibe el sistema suscrito). */
export const EventoWebhook = z
  .object({
    id: uuid,
    tipo: z.enum([...EVENTOS_WEBHOOK, 'webhook.prueba']),
    creadoEn: instante,
    ambiente: z.enum(['certificacion', 'produccion']),
    emisor: z.object({ id: uuid, rut: z.string() }),
    datos: z
      .object({
        dte: z
          .object({
            id: uuid,
            tipoDte: z.number().int(),
            folio: nulo(z.number().int()),
            fechaEmision: z.string().openapi({ example: '2026-10-20' }),
            estado: estadoDte,
            estadoSii: nulo(z.string()),
            estadoSiiDetalle: nulo(z.string()),
            trackId: nulo(z.string()),
            montoNeto: z.number().int(),
            montoExento: z.number().int(),
            iva: z.number().int(),
            montoTotal: z.number().int(),
            receptor: z.object({ rut: nulo(z.string()), razonSocial: nulo(z.string()) }),
            links: z.object({ api: z.string(), xml: z.string(), pdf: z.string() }),
          })
          .optional(),
        cotizacion: nulo(
          z.object({
            id: uuid,
            numero: z.number().int(),
            // Las entregas anteriores al 28-10-2026 no lo traen.
            numeroExterno: nulo(z.string()).optional(),
            origen: z.enum(['propia', 'externa']),
            origenNombre: nulo(z.string()),
            idExterno: nulo(z.string()),
            estado: estadoCotizacion,
            ordenCompra: nulo(z.object({ numero: z.string(), fecha: nulo(z.string()) })),
            links: z.object({ api: z.string() }),
          }),
        )
          .optional()
          .openapi({
            description:
              'En `dte.*`, la cotización desde la que se facturó el documento (null si no hay); en `cotizacion.facturada`, la cotización',
          }),
        conReparos: z.boolean().optional().openapi({ description: 'Sólo en `dte.aceptado`' }),
        para: z
          .array(z.string())
          .optional()
          .openapi({ description: 'Sólo en `dte.correo_enviado`' }),
        mensaje: z.string().optional().openapi({ description: 'Sólo en `webhook.prueba`' }),
      })
      .passthrough(),
  })
  .openapi('EventoWebhook');

// --- Cotizaciones (ADR-023) ---

const camposCotizacion = {
  id: uuid,
  emisorId: uuid,
  numero: z.number().int().openapi({ description: 'Correlativo por emisor' }),
  origen: z.enum(['propia', 'externa']),
  origenNombre: nulo(z.string()).openapi({
    description: 'Sistema que la creó (un CRM, una tienda…)',
  }),
  idExterno: nulo(z.string()),
  numeroExterno: nulo(z.string()).openapi({
    description:
      'Número con que la identifica el sistema de origen («C-3008»); se muestra y se cita en vez del correlativo',
  }),
  fechaEmision: dia,
  vigenteHasta: nulo(dia),
  receptorId: uuid,
  receptorSnapshot,
  montoNeto: z.number().int(),
  montoExento: z.number().int(),
  iva: z.number().int(),
  montoTotal: z.number().int(),
  ocNumero: nulo(z.string()).openapi({
    description: 'Orden de compra del cliente: al facturar va como referencia 801',
  }),
  estado: estadoCotizacion,
  estadoEn: nulo(instante),
  enviadaEn: nulo(instante),
  createdAt: instante,
  updatedAt: instante,
};

export const CotizacionListado = z
  .object({
    ...camposCotizacion,
    documentos: z.number().int().openapi({ description: 'DTE facturados desde ella' }),
  })
  .openapi('CotizacionListado');

const itemCotizacion = z.object({
  id: uuid,
  cotizacionId: uuid,
  nroLinea: z.number().int(),
  productoId: nulo(uuid),
  codigo: nulo(z.string()),
  nombre: z.string(),
  descripcion: nulo(z.string()),
  cantidad: z.number(),
  unidad: nulo(z.string()),
  precioUnitario: z.number(),
  descuentoPct: nulo(z.number()),
  descuentoMonto: nulo(z.number().int()),
  monto: z.number().int(),
  exento: z.boolean(),
  cantidadFacturada: z
    .number()
    .openapi({ description: 'Cuánto de la línea ya se llevó a un DTE (facturación parcial)' }),
});

export const Cotizacion = z
  .object({
    ...camposCotizacion,
    formaPago: nulo(z.number().int()),
    tasaIva: z.number(),
    descuentoGlobalPct: nulo(z.number()),
    descuentoGlobalMonto: nulo(z.number().int()),
    condiciones: nulo(z.string()),
    observaciones: nulo(z.string()),
    ocFecha: nulo(dia),
    estadoNota: nulo(z.string()),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    items: z.array(itemCotizacion),
    dtes: z
      .array(
        z.object({
          id: uuid,
          tipoDte: z.number().int(),
          folio: nulo(z.number().int()),
          estado: estadoDte,
          fechaEmision: dia,
        }),
      )
      .optional()
      .openapi({ description: 'En el detalle: los DTE facturados desde ella' }),
  })
  .openapi('Cotizacion');

// --- Órdenes de compra (ADR-026) ---

const estadoOrdenCompra = z.enum([
  'borrador',
  'enviada',
  'confirmada',
  'recibida_parcial',
  'recibida',
  'cerrada',
  'anulada',
]);

const proveedorSnapshot = z
  .object({
    rut: z.string().optional(),
    idExtranjero: z.string().optional(),
    codigoPais: z.string(),
    razonSocial: z.string(),
    giro: z.string().optional(),
    direccion: z.string().optional(),
    comuna: z.string().optional(),
    ciudad: z.string().optional(),
    contacto: z.string().optional(),
    correo: z.string().optional(),
  })
  .openapi({ description: 'El proveedor como quedó en la orden' });

const camposOrdenCompra = {
  id: uuid,
  emisorId: uuid,
  numero: z.number().int().openapi({ description: 'Correlativo por emisor' }),
  fechaEmision: dia,
  fechaEntrega: nulo(dia),
  proveedorId: uuid,
  proveedorSnapshot,
  moneda: z.string().openapi({ example: 'USD', description: 'ISO 4217' }),
  tipoCambio: nulo(z.number()).openapi({ description: 'Pesos por unidad; informativo' }),
  montoNeto: z.number(),
  montoExento: z.number(),
  tasaIva: z.number().openapi({ description: '0 en moneda extranjera' }),
  iva: z.number(),
  montoTotal: z.number(),
  descuentoGlobalPct: nulo(z.number()),
  descuentoGlobalMonto: nulo(z.number()),
  estado: estadoOrdenCompra,
  estadoEn: nulo(instante),
  enviadaEn: nulo(instante),
  importacionId: nulo(uuid).openapi({ description: 'Carpeta de importación a la que pertenece' }),
  createdAt: instante,
  updatedAt: instante,
};

const OrdenCompraListado = z
  .object({
    ...camposOrdenCompra,
    avanceRecepcion: z.number().openapi({ description: 'Lo recibido de 0 a 1' }),
    facturas: z.number().int().openapi({ description: 'Facturas del proveedor vinculadas' }),
  })
  .openapi('OrdenCompraListado');

export const PaginaOrdenesCompra = z
  .object({
    data: z.array(OrdenCompraListado),
    next_cursor: nulo(uuid).openapi({
      description: 'Pasar como `cursor` para la página siguiente',
    }),
    totales: z
      .array(
        z.object({
          moneda: z.string(),
          cantidad: z.number().int(),
          neto: z.number(),
          exento: z.number(),
          iva: z.number(),
          total: z.number(),
        }),
      )
      .openapi({ description: 'Todo lo filtrado (no sólo la página), por moneda' }),
  })
  .openapi('PaginaOrdenesCompra');

const itemOrdenCompra = z.object({
  id: uuid,
  ordenCompraId: uuid,
  nroLinea: z.number().int(),
  productoId: nulo(uuid),
  codigo: nulo(z.string()),
  nombre: z.string(),
  descripcion: nulo(z.string()),
  cantidad: z.number(),
  unidad: nulo(z.string()),
  precioUnitario: z.number(),
  descuentoPct: nulo(z.number()),
  descuentoMonto: nulo(z.number()),
  monto: z.number(),
  exento: z.boolean(),
  cantidadRecibida: z.number().openapi({ description: 'Suma de las recepciones de la línea' }),
  pesoKg: nulo(z.number()).openapi({ description: 'Peso de la línea, para prorratear por peso' }),
});

export const OrdenCompra = z
  .object({
    ...camposOrdenCompra,
    lugarEntrega: nulo(z.string()),
    incoterm: nulo(z.string()),
    formaPago: nulo(z.number().int()),
    condiciones: nulo(z.string()),
    observaciones: nulo(z.string()),
    estadoNota: nulo(z.string()),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    items: z.array(itemOrdenCompra),
  })
  .openapi('OrdenCompra');

export const OrdenCompraDetalle = OrdenCompra.extend({
  recepciones: z.array(
    z.object({
      id: uuid,
      ordenCompraId: uuid,
      fecha: dia,
      nota: nulo(z.string()),
      createdByTipo: actor,
      createdById: nulo(z.string()),
      createdAt: instante,
      items: z.array(z.object({ nroLinea: z.number().int(), cantidad: z.number() })),
    }),
  ),
  recibidos: z.array(
    z.object({
      id: uuid,
      tipoDte: z.number().int(),
      folio: z.number().int(),
      fechaEmision: dia,
      montoNeto: z.number().int(),
      montoExento: z.number().int(),
      iva: z.number().int(),
      montoTotal: z.number().int(),
      estado: z.enum(['pendiente', 'aceptado', 'reclamado']),
    }),
  ),
  avanceRecepcion: z.number().openapi({ description: 'Lo recibido de 0 a 1' }),
  facturado: nulo(z.number()).openapi({
    description: 'Neto más exento de las facturas vinculadas; null en moneda extranjera',
  }),
}).openapi('OrdenCompraDetalle');

export const PropuestaOrdenDesdeRecibido = z
  .object({
    simulado: z.literal(true),
    proveedor: z.object({ id: nulo(uuid), rut: z.string(), razonSocial: z.string() }),
    fecha: dia,
    montoTotal: z.number().int(),
    lineas: z.array(
      z.object({
        nroLinea: z.number().int(),
        codigo: nulo(z.string()),
        nombre: z.string(),
        cantidad: z.number(),
        unidad: nulo(z.string()),
        precioUnitario: z.number(),
        descuentoPorcentaje: nulo(z.number()),
        exento: z.boolean(),
        productoId: nulo(uuid),
        producto: nulo(
          z.object({
            id: uuid,
            codigo: z.string(),
            nombre: z.string(),
            controlaStock: z.boolean(),
          }),
        ),
      }),
    ),
  })
  .openapi('PropuestaOrdenDesdeRecibido', {
    description: 'Lo que se crearía; `proveedor.id` null si el proveedor se agregará al catálogo',
  });

// --- Listados: resúmenes y detalle de recibidos (fase 2b) ---

const resumenListado = {
  documentos: z.number().int(),
  porTipo: z.record(z.number().int()).openapi({ description: 'Tipo de documento → cantidad' }),
  montoNeto: z.number().int(),
  montoExento: z.number().int(),
  iva: z.number().int(),
  montoTotal: z.number().int(),
};

export const ResumenDtes = z.object(resumenListado).openapi('ResumenDtes', {
  description: 'Totales de lo filtrado: las notas de crédito restan.',
});

export const ResumenRecibidos = z
  .object({
    ...resumenListado,
    sinLineas: z.number().int().openapi({
      description: 'Recibidos sin líneas extraídas (POST /recibidos/completar-lineas)',
    }),
  })
  .openapi('ResumenRecibidos');

export const RecibidoDetalle = Recibido.extend({
  impuestosAdicionales: z.array(
    z.object({ tipo: z.number().int(), tasa: z.number().optional(), monto: z.number() }),
  ),
  lineasEn: nulo(instante).openapi({ description: 'null: líneas aún no extraídas del XML' }),
  items: z.array(
    z.object({
      id: uuid,
      recibidoId: uuid,
      nroLinea: z.number().int(),
      codigo: nulo(z.string()),
      nombre: z.string(),
      descripcion: nulo(z.string()),
      cantidad: nulo(z.number()),
      unidad: nulo(z.string()),
      precioUnitario: nulo(z.number()),
      descuentoPct: nulo(z.number()),
      descuentoMonto: nulo(z.number().int()),
      monto: z.number().int(),
      exento: z.boolean(),
    }),
  ),
  referencias: z.array(
    z.object({
      id: uuid,
      recibidoId: uuid,
      nroLinea: z.number().int(),
      tipoDocRef: z.string(),
      folioRef: z.string(),
      fechaRef: nulo(dia),
      codigoRef: nulo(z.number().int()),
      razon: nulo(z.string()),
    }),
  ),
  siiEventos: nulo(
    z.array(
      z.object({
        accion: z.string().openapi({ description: 'ACD, ERM, RCD, RFP, RFT, NCA o ENC' }),
        glosa: z.string(),
        rutResponsable: z.string(),
        fecha: z.string().openapi({ description: 'Hora de Chile, AAAA-MM-DDTHH:MM:SS' }),
      }),
    ),
  ).openapi({ description: 'Eventos del SII en la última consulta; null si nunca se consultó' }),
  tramitesSii: z.array(
    z.object({
      id: uuid,
      recibidoId: uuid,
      accion: z.string(),
      codigoSii: nulo(z.number().int()),
      glosa: z.string(),
      resultado: z.enum([
        'registrado',
        'ya_registrado',
        'reintentar',
        'rechazado',
        'sin_respuesta',
      ]),
      nota: nulo(z.string()),
      createdByTipo: z.enum(['usuario', 'api_key', 'sistema']),
      createdById: nulo(z.string()),
      createdAt: instante,
    }),
  ),
  ordenCompra: nulo(
    z.object({ id: uuid, numero: z.number().int(), estado: estadoOrdenCompra, moneda: z.string() }),
  ).openapi({ description: 'Orden de compra nuestra que esta factura cubre' }),
}).openapi('RecibidoDetalle');

export const ResultadoCompletarLineas = z
  .object({
    procesados: z.number().int(),
    conError: z
      .number()
      .int()
      .openapi({ description: 'XML que no se pudieron leer (quedan marcados)' }),
    pendientes: z.number().int(),
  })
  .openapi('ResultadoCompletarLineas');

// --- Registro de Compras y Ventas e IVA (ADR-024) ---

const operacionRcv = z.enum(['ventas', 'compras']);
const estadoRcv = z.enum(['REGISTRO', 'PENDIENTE', 'NO_INCLUIR', 'RECLAMADO']);
const cuadraturaRcv = z.enum(['coincide', 'monto_distinto', 'solo_sii']);
const conteoCuadratura = z.object({
  coincide: z.number().int(),
  monto_distinto: z.number().int(),
  solo_sii: z.number().int(),
});

export const TotalesTipoRcv = z
  .object({
    tipoDte: z.number().int(),
    nombre: z.string().optional(),
    documentos: z.number().int(),
    montoExento: z.number().int(),
    montoNeto: z.number().int(),
    iva: z.number().int().openapi({ description: 'En compras, el recuperable' }),
    ivaNoRecuperable: z.number().int(),
    ivaUsoComun: z.number().int(),
    ivaActivoFijo: z.number().int(),
    montoTotal: z.number().int(),
  })
  .openapi('TotalesTipoRcv');

export const ConfigIva = z
  .object({
    diaPago: z.union([z.literal(12), z.literal(20)]),
    ppmTasa: nulo(z.number()),
    remanenteInicial: nulo(z.object({ periodo: z.string(), monto: z.number().int() })),
  })
  .openapi('ConfigIva');

export const F29Periodo = z
  .object({
    id: uuid,
    emisorId: uuid,
    periodo: z.string().openapi({ example: '2026-01' }),
    propuestaSii: nulo(
      z.object({
        debito: nulo(z.number().int()).optional(),
        credito: nulo(z.number().int()).optional(),
        remanenteAnterior: nulo(z.number().int()).optional(),
        ivaDeterminado: nulo(z.number().int()).optional(),
        ppm: nulo(z.number().int()).optional(),
        total: nulo(z.number().int()).optional(),
      }),
    ),
    declarado: nulo(
      z.object({
        total: nulo(z.number().int()).optional(),
        remanenteSiguiente: nulo(z.number().int()).optional(),
        fecha: nulo(z.string()).optional(),
      }),
    ),
    nota: nulo(z.string()),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('F29Periodo');

export const RcvPeriodos = z
  .array(
    z.object({
      periodo: z.string().openapi({ example: '2026-01' }),
      secciones: z.array(
        z.object({
          operacion: operacionRcv,
          estado: estadoRcv,
          resumenEn: nulo(instante),
          detalleEn: nulo(instante),
          filas: z.number().int(),
        }),
      ),
      f29: nulo(z.object({ propuestaSii: z.boolean(), declarado: z.boolean() })),
    }),
  )
  .openapi('RcvPeriodos');

export const RcvPeriodo = z
  .object({
    periodo: z.string().openapi({ example: '2026-01' }),
    secciones: z.array(
      z.object({
        id: nulo(uuid),
        operacion: operacionRcv,
        estado: estadoRcv,
        resumenSii: nulo(z.array(TotalesTipoRcv)).openapi({
          description: 'Totales oficiales traídos con el certificado',
        }),
        resumenEn: nulo(instante),
        detalleEn: nulo(instante),
        archivoNombre: nulo(z.string()),
        filas: z.number().int(),
        filasConError: z.number().int(),
        detalle: z.array(TotalesTipoRcv).openapi({ description: 'Totales del CSV cargado' }),
        cuadratura: conteoCuadratura,
      }),
    ),
    propios: z.object({ ventas: z.array(TotalesTipoRcv), compras: z.array(TotalesTipoRcv) }),
    soloPropio: z.object({
      ventas: z.array(
        z.object({
          id: uuid,
          fuente: z.enum(['dte', 'sin_xml']),
          tipoDte: z.number().int(),
          folio: z.number().int(),
          fechaEmision: dia,
          receptorRut: z.string(),
          receptorRazonSocial: z.string(),
          montoTotal: z.number().int(),
          estado: z.string(),
        }),
      ),
      compras: z.array(
        z.object({
          id: uuid,
          rutEmisor: z.string(),
          razonSocialEmisor: z.string(),
          tipoDte: z.number().int(),
          folio: z.number().int(),
          fechaEmision: dia,
          recibidoEn: instante,
          montoTotal: z.number().int(),
          estado: z.string(),
        }),
      ),
    }),
    f29: nulo(F29Periodo),
    config: ConfigIva,
  })
  .openapi('RcvPeriodo');

export const RcvDocumento = z
  .object({
    id: uuid,
    seccionId: uuid,
    emisorId: uuid,
    periodo: z.string(),
    operacion: operacionRcv,
    estado: estadoRcv,
    tipoDte: z.number().int(),
    folio: z.number().int(),
    rutContraparte: z.string(),
    razonSocial: z.string(),
    fechaEmision: dia,
    fechaRecepcionSii: nulo(instante),
    fechaAcuse: nulo(instante),
    fechaReclamo: nulo(instante),
    tipoTransaccion: nulo(z.string()),
    montoExento: z.number().int(),
    montoNeto: z.number().int(),
    iva: z.number().int(),
    ivaNoRecuperable: z.number().int(),
    codigoIvaNoRecuperable: nulo(z.string()),
    ivaUsoComun: z.number().int(),
    netoActivoFijo: z.number().int(),
    ivaActivoFijo: z.number().int(),
    ivaRetenido: z.number().int(),
    otrosImpuestos: nulo(
      z.array(z.object({ codigo: z.string(), valor: z.number(), tasa: nulo(z.number()) })),
    ),
    montoTotal: z.number().int(),
    refTipo: nulo(z.number().int()),
    refFolio: nulo(z.number().int()),
    datosFuente: z.record(z.string()),
    dteId: nulo(uuid),
    dteSinXmlId: nulo(uuid),
    dteRecibidoId: nulo(uuid),
    cuadratura: cuadraturaRcv,
    diferencias: nulo(z.record(z.object({ sii: z.number(), propio: z.number() }))),
    createdAt: instante,
  })
  .openapi('RcvDocumento');

export const ResultadoCargaRcv = z
  .object({
    simulado: z.boolean(),
    archivos: z.array(
      z.object({
        nombre: z.string(),
        periodo: nulo(z.string()),
        operacion: nulo(operacionRcv),
        estado: nulo(estadoRcv),
        filas: z.number().int(),
        repetidas: z.number().int(),
        errores: z.array(z.object({ linea: z.number().int(), motivo: z.string() })),
        cuadratura: nulo(conteoCuadratura),
        filasAnteriores: z.number().int(),
        avisos: z.array(z.string()),
      }),
    ),
  })
  .openapi('ResultadoCargaRcv');

const lineaIva = z.object({
  tipoDte: z.number().int(),
  documentos: z.number().int(),
  signo: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
  monto: z.number().int(),
});

export const CierreMes = z
  .object({
    periodo: z.string().openapi({ example: '2026-11' }),
    pasos: z.array(
      z.object({
        clave: z.enum(['ventas', 'compras', 'recibidos', 'iva', 'declarado']),
        titulo: z.string(),
        estado: z.enum(['listo', 'pendiente', 'sin_datos', 'aviso']),
        resumen: z.string(),
        detalle: z.array(z.string()),
        enlace: z.string().openapi({ description: 'Pantalla de la web donde se resuelve' }),
      }),
    ),
    listo: z.boolean().openapi({ description: 'Todos los pasos listos o con aviso' }),
    totalAPagar: nulo(z.number().int()),
    fechaPago: nulo(dia),
  })
  .openapi('CierreMes');

export const CalculoIva = z
  .object({
    periodo: z.string(),
    fuentes: z.object({
      ventas: z.enum(['detalle', 'resumen', 'propio', 'ninguna']),
      compras: z.enum(['detalle', 'resumen', 'propio', 'ninguna']),
    }),
    debito: z.object({ lineas: z.array(lineaIva), total: z.number().int() }),
    credito: z.object({
      lineas: z.array(lineaIva),
      total: z.number().int(),
      ivaNoRecuperable: z.number().int(),
      ivaUsoComun: z.number().int(),
      ivaActivoFijo: z.number().int(),
    }),
    remanenteAnterior: z.object({
      monto: z.number().int(),
      origen: z.enum(['declarado', 'estimado', 'configuracion', 'ninguno']),
    }),
    ivaDeterminado: z.number().int(),
    ivaAPagar: z.number().int(),
    remanenteSiguiente: z.number().int(),
    ppm: nulo(z.object({ tasa: z.number(), base: z.number().int(), monto: z.number().int() })),
    totalAPagar: z.number().int(),
    diaPago: z.union([z.literal(12), z.literal(20)]),
    fechaPago: z.string().openapi({ example: '2026-02-20' }),
    porDecidir: z.object({
      documentos: z.number().int(),
      iva: z.number().int(),
      enBandeja: z.number().int(),
      ivaBandeja: z.number().int(),
    }),
    texto: z.string(),
    avisos: z.array(z.string()),
  })
  .openapi('CalculoIva');

// --- Historial e inteligencia de negocios (ADR-022, fase 6) ---

const montosVenta = {
  documentos: z.number().int(),
  montoNeto: z.number().int(),
  montoExento: z.number().int(),
  iva: z.number().int(),
  montoTotal: z.number().int(),
};
const MontosVenta = z.object(montosVenta).openapi('MontosVenta');
const MesVenta = z
  .object({
    mes: z.string().openapi({ example: '2026-01' }),
    ...montosVenta,
    anterior: MontosVenta.openapi({ description: 'El mismo mes del año anterior' }),
  })
  .openapi('MesVenta');
const rango = z.object({
  desde: z.string().openapi({ example: '2026-01-01' }),
  hasta: z.string().openapi({ example: '2026-10-26' }),
});
const periodoReporte = {
  anio: z.number().int(),
  actual: rango,
  anterior: rango.openapi({ description: 'El mismo tramo del año anterior' }),
};
const ClienteVentas = z
  .object({
    empresaId: nulo(uuid).openapi({ description: 'Null si el RUT no está en Clientes' }),
    rut: z.string(),
    razonSocial: z.string(),
    ...montosVenta,
    ultimaVez: dia,
  })
  .openapi('ClienteVentas');
const ProductoVentas = z
  .object({
    productoId: uuid,
    codigo: z.string(),
    nombre: z.string(),
    documentos: z.number().int(),
    cantidad: z.number(),
    monto: z.number().int().openapi({
      description: 'Neto de las líneas (las de boleta sin IVA), sin el descuento global',
    }),
    ultimaVez: dia,
    costo: nulo(z.number().int()).optional().openapi({
      description:
        'Sólo en el panel: costo de lo vendido según el kardex; null si el producto no lleva inventario',
    }),
  })
  .openapi('ProductoVentas');
const DocumentoVenta = z
  .object({
    fuente: z.enum(['dte', 'sin_xml']),
    id: uuid,
    tipoDte: z.number().int(),
    folio: nulo(z.number().int()),
    fechaEmision: dia,
    fechaVencimiento: nulo(dia),
    estado: z.string(),
    montoTotal: z.number().int().openapi({ description: 'Negativo en las notas de crédito' }),
  })
  .openapi('DocumentoVenta');
const cantidadMonto = {
  documentos: z.number().int(),
  cantidad: z.number(),
  monto: z.number().int(),
};

export const PanelVentas = z
  .object({
    ...periodoReporte,
    periodo: nulo(z.string()).openapi({ description: 'Mes o trimestre pedido; null si es el año' }),
    margen: z
      .object({
        ventas: z.number().int(),
        costo: z.number().int(),
        margen: z.number().int(),
        porcentaje: nulo(z.number()),
      })
      .openapi('MargenVentas', {
        description:
          'Margen bruto de lo que lleva inventario: venta neta de esas líneas menos su costo según el kardex',
      }),
    totales: z.object({
      actual: MontosVenta,
      anterior: MontosVenta,
      clientes: z.number().int(),
    }),
    meses: z.array(MesVenta),
    clientes: z.array(ClienteVentas),
    productos: z.array(ProductoVentas),
    lineasSinProducto: z.number().int(),
    estados: z.record(z.number().int()).openapi({ description: 'Documentos propios por estado' }),
    pendientesSii: z.number().int(),
    recibidosPorVencer: z.object({
      cantidad: z.number().int(),
      montoTotal: z.number().int(),
      proximos: z.array(
        z.object({
          id: uuid,
          tipoDte: z.number().int(),
          folio: z.number().int(),
          razonSocialEmisor: z.string(),
          plazoReclamo: dia,
          montoTotal: z.number().int(),
        }),
      ),
    }),
  })
  .openapi('PanelVentas');

export const FichaCliente = z
  .object({
    ...periodoReporte,
    empresa: z.object({
      id: uuid,
      rut: z.string(),
      razonSocial: z.string(),
      giro: nulo(z.string()),
    }),
    totales: z.object({ actual: MontosVenta, anterior: MontosVenta }),
    resumen: z.object({ ...montosVenta, primera: nulo(dia), ultima: nulo(dia) }),
    porAnio: z.array(z.object({ anio: z.number().int(), ...montosVenta })),
    meses: z.array(MesVenta),
    productos: z.array(ProductoVentas),
    recientes: z.array(DocumentoVenta),
    porVencer: z.array(DocumentoVenta),
  })
  .openapi('FichaCliente');

export const FichaProducto = z
  .object({
    ...periodoReporte,
    producto: z.object({
      id: uuid,
      codigo: z.string(),
      nombre: z.string(),
      unidad: z.string(),
      precioNeto: z.number(),
      exento: z.boolean(),
      activo: z.boolean(),
    }),
    totales: z.object({ actual: z.object(cantidadMonto), anterior: z.object(cantidadMonto) }),
    resumen: z.object({
      ...cantidadMonto,
      clientes: z.number().int(),
      primera: nulo(dia),
      ultima: nulo(dia),
    }),
    porAnio: z.array(z.object({ anio: z.number().int(), ...cantidadMonto })),
    meses: z.array(
      z.object({
        mes: z.string(),
        ...cantidadMonto,
        precioPromedio: nulo(z.number()),
        anterior: z.object(cantidadMonto),
      }),
    ),
    clientes: z.array(
      z.object({
        empresaId: nulo(uuid),
        rut: z.string(),
        razonSocial: z.string(),
        ...cantidadMonto,
        ultimaVez: dia,
      }),
    ),
    precios: z.array(z.object({ precioNeto: z.number(), vigenteDesde: instante })),
  })
  .openapi('FichaProducto');

// --- Inventario (ADR-026, etapa 2) ---

const saldoInventario = {
  id: uuid,
  codigo: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  activo: z.boolean(),
  controlaStock: z.boolean(),
  stock: z.number(),
  costoPromedio: z.number().openapi({ description: 'Pesos por unidad' }),
  valor: z.number().int().openapi({ description: 'Stock por costo promedio; el negativo vale 0' }),
};

export const ListadoInventario = z
  .object({
    data: z.array(z.object({ ...saldoInventario, ultimoMovimiento: nulo(dia) })),
    totales: z.object({
      productos: z.number().int(),
      valor: z.number().int(),
      negativos: z.number().int(),
    }),
  })
  .openapi('ListadoInventario');

export const ProductoPorReponer = z
  .object({
    ...saldoInventario,
    stockMinimo: z.number(),
    enCamino: z
      .number()
      .openapi({ description: 'Pendiente de recibir en órdenes de compra abiertas' }),
    sugerido: z.number().int().openapi({
      description: 'Para llegar al doble del mínimo, descontando lo que viene',
    }),
    proveedor: nulo(z.object({ id: uuid, razonSocial: z.string(), rut: nulo(z.string()) })).openapi(
      {
        description: 'Proveedor preferido del producto',
      },
    ),
    ultimoPrecio: nulo(
      z.object({
        proveedorId: uuid,
        proveedor: z.string(),
        moneda: z.string(),
        precioUnitario: z.number(),
        fecha: dia,
      }),
    ),
  })
  .openapi('ProductoPorReponer');

export const MovimientoInventario = z
  .object({
    id: uuid,
    emisorId: uuid,
    productoId: uuid,
    fecha: dia,
    tipo: z.enum([
      'stock_inicial',
      'entrada_compra',
      'salida_venta',
      'ajuste',
      'reverso',
      'ajuste_costo',
      'devolucion_venta',
    ]),
    cantidad: z.number().openapi({ description: 'Positiva entra, negativa sale' }),
    costoUnitario: z.number(),
    valor: z
      .number()
      .openapi({ description: 'Pesos que un ajuste de costo suma al valor del stock' }),
    stockResultante: z.number(),
    costoResultante: z.number(),
    dteId: nulo(uuid),
    ordenCompraItemId: nulo(uuid),
    recepcionId: nulo(uuid),
    reversoDeId: nulo(uuid),
    importacionId: nulo(uuid),
    nota: nulo(z.string()),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    createdAt: instante,
  })
  .openapi('MovimientoInventario');

export const PrecioCompra = z
  .object({
    proveedorId: uuid,
    proveedor: z.string(),
    ordenCompraId: uuid,
    numero: z.number().int(),
    fecha: dia,
    moneda: z.string(),
    precioUnitario: z.number().openapi({ description: 'En la moneda de la orden, sin descuento' }),
    descuentoPct: nulo(z.number()),
    cantidad: z.number(),
  })
  .openapi('PrecioCompra');

export const FichaInventario = z
  .object({
    producto: z.object(saldoInventario),
    movimientos: z.object({
      data: z.array(
        MovimientoInventario.extend({
          documento: nulo(
            z.object({ id: uuid, tipoDte: z.number().int(), folio: nulo(z.number().int()) }),
          ),
          ordenCompra: nulo(z.object({ id: uuid, numero: z.number().int() })),
          reversado: z.boolean(),
        }),
      ),
      next_cursor: nulo(z.string()),
    }),
    preciosCompra: z.array(PrecioCompra),
  })
  .openapi('FichaInventario');

// --- Importaciones y gastos sin DTE (ADR-026, etapa 3) ---

export const Gasto = z
  .object({
    id: uuid,
    emisorId: uuid,
    fecha: dia,
    descripcion: z.string(),
    proveedorId: nulo(uuid),
    proveedor: nulo(z.string()),
    documento: nulo(z.string()),
    categoria: nulo(z.string()),
    moneda: z.string(),
    montoMoneda: z.number(),
    tipoCambio: nulo(z.number()),
    monto: z.number().int().openapi({ description: 'En pesos' }),
    notas: nulo(z.string()),
    cuentaId: nulo(uuid).openapi({ description: 'Cuenta de tesorería desde la que se pagó' }),
    cuenta: nulo(z.object({ id: uuid, nombre: z.string() })).optional(),
    recurrente: z.boolean().openapi({ description: 'Se repite cada mes (flujo de caja)' }),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('Gasto');

export const PaginaGastos = z
  .object({
    data: z.array(Gasto),
    next_cursor: nulo(uuid),
    totales: z.object({
      gastos: z.number().int(),
      monto: z
        .number()
        .int()
        .openapi({ description: 'En pesos, de todos los que cumplen el filtro' }),
    }),
  })
  .openapi('PaginaGastos');

export const CategoriaGasto = z
  .object({ categoria: z.string(), gastos: z.number().int(), monto: z.number().int() })
  .openapi('CategoriaGasto');

const camposImportacion = {
  id: uuid,
  emisorId: uuid,
  numero: z.number().int(),
  nombre: nulo(z.string()),
  moneda: z.string(),
  tipoCambio: nulo(z.number()).openapi({ description: 'Pesos por unidad según la DIN' }),
  dinNumero: nulo(z.string()),
  dinFecha: nulo(dia),
  dinIva: nulo(z.number().int()).openapi({ description: 'Crédito fiscal, no costo' }),
  notas: nulo(z.string()),
  estado: z.enum(['abierta', 'cerrada']),
  cerradaEn: nulo(instante),
  createdByTipo: actor,
  createdById: nulo(z.string()),
  createdAt: instante,
  updatedAt: instante,
};

export const ImportacionListado = z
  .object({
    ...camposImportacion,
    ordenes: z.array(z.object({ id: uuid, numero: z.number().int(), proveedor: z.string() })),
    totalGastos: z.number().int(),
  })
  .openapi('ImportacionListado');

const lineaCosteo = z.object({
  id: uuid,
  ordenCompraItemId: uuid,
  ordenCompraId: uuid,
  numeroOrden: z.number().int(),
  productoId: nulo(uuid),
  codigo: nulo(z.string()),
  nombre: z.string(),
  cantidad: z.number(),
  fob: z.number().openapi({ description: 'En pesos, al tipo de cambio de la DIN' }),
  gastos: z.number().int(),
  total: z.number(),
  costoUnitario: z.number(),
  provisional: nulo(z.number()).openapi({ description: 'Valor con que entró al inventario' }),
  ajuste: nulo(z.number()).openapi({ description: 'Cargado al valor del stock al cerrar' }),
});

export const Importacion = z
  .object({
    ...camposImportacion,
    ordenes: z.array(
      z.object({
        id: uuid,
        numero: z.number().int(),
        estado: estadoOrdenCompra,
        fechaEmision: dia,
        moneda: z.string(),
        tipoCambio: nulo(z.number()),
        proveedor: z.string(),
        montoTotal: z.number(),
        items: z.array(
          z.object({
            id: uuid,
            nroLinea: z.number().int(),
            productoId: nulo(uuid),
            codigo: nulo(z.string()),
            nombre: z.string(),
            cantidad: z.number(),
            cantidadRecibida: z.number(),
            monto: z.number(),
            pesoKg: nulo(z.number()),
          }),
        ),
      }),
    ),
    gastos: z.array(
      z.object({
        id: uuid,
        origen: z.enum(['recibido', 'gasto', 'din']),
        concepto: z.string(),
        monto: z.number().int(),
        metodo: z.enum(['fob', 'peso', 'cantidad', 'directo']),
        ordenCompraItemId: nulo(uuid),
        recibido: nulo(
          z.object({
            id: uuid,
            tipoDte: z.number().int(),
            folio: z.number().int(),
            razonSocialEmisor: z.string(),
            fechaEmision: dia,
          }),
        ),
        gasto: nulo(Gasto),
      }),
    ),
    registroDin: nulo(
      z.object({
        periodo: z.string(),
        fechaEmision: dia,
        iva: z.number().int(),
        montoTotal: z.number().int(),
      }),
    ).openapi({ description: 'Fila 914 del Registro de compras con el número de la DIN' }),
    costeo: nulo(z.array(lineaCosteo)).openapi({
      description: 'Guardado al cerrar; en una carpeta abierta, calculado al momento',
    }),
    errorCosteo: nulo(z.object({ code: z.string(), message: z.string() })).openapi({
      description: 'Por qué todavía no se puede costear (falta tipo de cambio, peso…)',
    }),
  })
  .openapi('Importacion');

// --- Inteligencia artificial (ADR-029) ---

const proveedorIa = z.enum(['anthropic', 'openai', 'google']);
const funcionIa = z.string().openapi({ example: 'autocompletado_rut' });

export const ClaveIa = z
  .object({
    proveedor: proveedorIa,
    nombre: z.string(),
    consola: z.string().openapi({ description: 'Dónde se crea la clave' }),
    ejemplo: z.string(),
    origen: nulo(z.enum(['base', 'entorno'])).openapi({
      description: 'Guardada cifrada en la base, tomada del `.env`, o no hay',
    }),
    prefijo: nulo(z.string()).openapi({ example: 'sk-ant-api03-Ab1x…' }),
    workspaceId: nulo(z.string()),
    verificadaEn: nulo(instante),
    ultimoUsoEn: nulo(instante),
    createdAt: nulo(instante),
  })
  .openapi('ClaveIa');

export const LimiteIa = z
  .object({
    funcion: z.string().openapi({ description: '`*` para toda la instalación' }),
    activo: z.boolean(),
    presupuestoMensualUsd: nulo(z.number()),
    limiteDiarioUsd: nulo(z.number()),
    maxUsosDia: nulo(z.number().int()),
    avisoPorcentaje: z.number().int(),
  })
  .openapi('LimiteIa');

export const LimitesIa = z.record(LimiteIa).openapi('LimitesIa');

export const VerificacionIa = z
  .object({
    ok: z.boolean(),
    mensaje: z.string(),
    modelos: z.array(z.string()),
  })
  .openapi('VerificacionIa');

export const ClaveIaGuardada = z
  .object({ clave: ClaveIa, verificacion: nulo(VerificacionIa) })
  .openapi('ClaveIaGuardada');

const precioModelo = z.object({
  nombre: z.string(),
  entrada: z.number(),
  salida: z.number(),
  cacheLectura: z.number(),
  cacheEscritura: z.number(),
});

export const EstadoIa = z
  .object({
    claves: z.array(ClaveIa),
    limites: z.record(LimiteIa),
    funciones: z.array(
      z.object({
        funcion: funcionIa,
        nombre: z.string(),
        descripcion: z.string(),
        proveedor: proveedorIa,
        modelos: z.array(z.string()),
        costoTipicoUsd: z.number(),
        disponible: z.boolean(),
        motivo: nulo(z.string()),
        gastoMesUsd: z.number(),
        usosMes: z.number().int(),
      }),
    ),
    mes: z.object({
      mes: z.string().openapi({ example: '2026-10' }),
      costoUsd: z.number(),
      usos: z.number().int(),
    }),
    avisos: z.array(z.string()),
    precios: z.object({
      modelos: z.record(precioModelo).openapi({ description: 'US$ por millón de tokens' }),
      busquedaWebUsd: z.number(),
    }),
  })
  .openapi('EstadoIa');

export const UsoIa = z
  .object({
    id: uuid,
    emisorId: nulo(uuid),
    funcion: funcionIa,
    proveedor: proveedorIa,
    modelo: z.string(),
    referencia: nulo(z.string()).openapi({ description: 'Sobre qué se consultó (el RUT)' }),
    tokensEntrada: z.number().int(),
    tokensSalida: z.number().int(),
    tokensCacheLectura: z.number().int(),
    tokensCacheEscritura: z.number().int(),
    busquedas: z.number().int(),
    costoUsd: z.number(),
    ms: z.number().int(),
    resultado: z.enum(['ok', 'sin_datos', 'error']),
    error: nulo(z.string()),
    actorTipo: actor,
    actorId: nulo(z.string()),
    createdAt: instante,
  })
  .openapi('UsoIa');

const totalConsumoIa = {
  usos: z.number().int(),
  costoUsd: z.number(),
  tokensEntrada: z.number().int(),
  tokensSalida: z.number().int(),
  busquedas: z.number().int(),
};

export const ConsumoIa = z
  .object({
    mes: z.string().openapi({ example: '2026-10' }),
    total: z.object(totalConsumoIa),
    porDia: z.array(z.object({ dia: z.string(), costoUsd: z.number(), usos: z.number().int() })),
    porFuncion: z.array(z.object({ funcion: funcionIa, ...totalConsumoIa })),
    porModelo: z.array(z.object({ modelo: z.string(), ...totalConsumoIa })),
    porEmisor: z.array(z.object({ emisorId: nulo(uuid), ...totalConsumoIa })),
    porResultado: z.object({
      ok: z.number().int(),
      sin_datos: z.number().int(),
      error: z.number().int(),
    }),
  })
  .openapi('ConsumoIa');

export const Inicio = z
  .object({
    pendientes: z.array(
      z.object({
        clave: z.string(),
        area: z.enum(['ventas', 'compras', 'finanzas', 'configuracion']),
        cantidad: z.number().int(),
        texto: z.string(),
        enlace: z.string(),
        urgencia: z.enum(['alta', 'normal']),
      }),
    ),
    alertas: z.array(
      z.object({
        clave: z.string(),
        nivel: z.number().int(),
        titulo: z.string(),
        texto: z.string(),
        enlace: z.string(),
      }),
    ),
    ultimosClientes: z
      .array(
        z.object({
          empresaId: uuid,
          razonSocial: z.string(),
          rut: z.string(),
          ultimoDteId: uuid,
          tipoDte: z.number().int(),
          fecha: z.string(),
          montoTotal: z.number(),
        }),
      )
      .nullable(),
    indicadores: z.object({
      mes: z.string(),
      ventas: z
        .object({ documentos: z.number().int(), neto: z.number(), total: z.number() })
        .nullable(),
      iva: z.object({ estimado: z.number(), fechaPago: z.string() }).nullable(),
    }),
    puestaEnMarcha: z
      .object({ certificado: z.boolean(), caf: z.boolean(), plantilla: z.boolean() })
      .nullable(),
  })
  .openapi('Inicio');

export const RegistroAuditoria = z
  .object({
    id: uuid,
    en: instante,
    tabla: z.string(),
    registroId: z.string(),
    accion: z.string(),
    actorTipo: actor,
    actorId: nulo(z.string()),
    actor: nulo(z.string()).openapi({ description: 'Nombre del usuario o de la API key' }),
    campos: z.array(z.string()),
    antes: z.unknown(),
    despues: z.unknown(),
  })
  .openapi('RegistroAuditoria');

// --- Cobros y pagos ---

export const CuentaTesoreria = z
  .object({
    id: uuid,
    emisorId: uuid,
    nombre: z.string(),
    tipo: z.enum(['banco', 'caja', 'otra']),
    banco: nulo(z.string()),
    numero: nulo(z.string()),
    moneda: z.string(),
    saldoInicial: z.number().int(),
    saldoInicialFecha: dia,
    activa: z.boolean(),
    cobrado: z.number().int(),
    pagado: z.number().int(),
    gastado: z.number().int().openapi({ description: 'Gastos sin DTE pagados desde la cuenta' }),
    fintocConectada: z
      .boolean()
      .openapi({ description: 'Conectada al conector opcional de Fintoc' }),
    columnasCartola: z
      .boolean()
      .openapi({ description: 'Tiene columnas de cartola elegidas a mano' }),
    claveCartola: z.boolean().openapi({
      description: 'Tiene guardada (cifrada) la clave para abrir sus cartolas protegidas',
    }),
    fintocAccountId: nulo(z.string()),
    fintocSincronizadoEn: nulo(instante),
    traspasado: z
      .number()
      .int()
      .openapi({ description: 'Traspasos entre cuentas propias: lo que entró menos lo que salió' }),
    saldo: z.number().int(),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('CuentaTesoreria');

const MedioPago = z.enum(['transferencia', 'efectivo', 'cheque', 'tarjeta', 'deposito', 'otro']);

export const Pago = z
  .object({
    id: uuid,
    emisorId: uuid,
    sentido: z.enum(['cobro', 'pago']),
    fecha: dia,
    monto: z.number().int(),
    medio: MedioPago,
    referencia: nulo(z.string()),
    notas: nulo(z.string()),
    anuladoEn: nulo(instante),
    anuladoMotivo: nulo(z.string()),
    createdAt: instante,
    cuenta: nulo(z.object({ id: uuid, nombre: z.string() })),
    empresa: nulo(z.object({ id: uuid, razonSocial: z.string(), rut: nulo(z.string()) })),
    asignaciones: z.array(
      z.object({
        id: uuid,
        monto: z.number().int(),
        dte: nulo(z.object({ id: uuid, tipoDte: z.number().int(), folio: nulo(z.number().int()) })),
        recibido: nulo(
          z.object({
            id: uuid,
            tipoDte: z.number().int(),
            folio: z.number().int(),
            razonSocialEmisor: z.string(),
          }),
        ),
      }),
    ),
  })
  .openapi('Pago');

export const DocumentoPorPagar = z
  .object({
    id: uuid,
    sentido: z.enum(['cobro', 'pago']),
    tipoDte: z.number().int(),
    folio: z.number().int(),
    fechaEmision: dia,
    vencimiento: dia,
    contraparte: z.object({ id: nulo(uuid), rut: nulo(z.string()), razonSocial: z.string() }),
    categoriaGasto: nulo(z.string()),
    total: z.number().int(),
    notasCredito: z.number().int(),
    pagado: z.number().int(),
    saldo: z.number().int(),
    estado: z.enum(['pendiente', 'parcial', 'vencida', 'pagada']),
    diasVencido: z.number().int(),
  })
  .openapi('DocumentoPorPagar');

export const DocumentosPorPagar = z
  .object({
    data: z.array(DocumentoPorPagar),
    truncado: z.boolean(),
    totales: z.object({
      documentos: z.number().int(),
      saldo: z.number().int(),
      vencido: z.number().int(),
    }),
  })
  .openapi('DocumentosPorPagar');

export const ConfigPagos = z
  .object({
    pagosDesde: nulo(dia),
    plantillaRecordatorio: nulo(z.string()),
    plantillaPorOmision: z.string().openapi({ description: 'La que se usa si no hay una propia' }),
  })
  .openapi('ConfigPagos');

const tramos = {
  al_dia: z.number().int().openapi({ description: 'Por vencer' }),
  '0_30': z.number().int(),
  '31_60': z.number().int(),
  '61_90': z.number().int(),
  mas_90: z.number().int(),
  total: z.number().int(),
};

const contraparteDoc = z.object({ id: nulo(uuid), rut: nulo(z.string()), razonSocial: z.string() });

export const Antiguedad = z
  .object({
    corte: dia,
    filas: z.array(
      z.object({
        contraparte: contraparteDoc,
        documentos: z.number().int(),
        venceDesde: dia,
        ...tramos,
      }),
    ),
    totales: z.object({ documentos: z.number().int(), ...tramos }),
  })
  .openapi('Antiguedad');

export const EstadoCuenta = z
  .object({
    corte: dia,
    empresa: z.object({ id: uuid, rut: z.string(), razonSocial: z.string() }),
    correos: z.array(z.string()).openapi({ description: 'A dónde iría por omisión' }),
    documentos: z.array(DocumentoPorPagar),
    pagos: z.array(Pago).openapi({ description: 'Los 10 últimos, sin los anulados' }),
    totales: z.object({ documentos: z.number().int(), ...tramos }),
  })
  .openapi('EstadoCuenta');

export const EstadoCuentaEncolado = z
  .object({
    encolado: z.literal(true),
    para: z.array(z.string()),
    asunto: z.string(),
    documentos: z.number().int(),
  })
  .openapi('EstadoCuentaEncolado');

export const ResultadoRecordatorios = z
  .object({
    simulado: z.boolean(),
    encolados: z.number().int(),
    data: z.array(
      z.object({
        empresaId: uuid,
        razonSocial: z.string(),
        para: z.array(z.string()),
        documentos: z.number().int(),
        total: z.number().int(),
        vencido: z.number().int(),
        asunto: z.string(),
        texto: z.string(),
        encolado: z.boolean(),
        motivo: nulo(z.string()),
      }),
    ),
    sinFicha: z
      .array(z.string())
      .openapi({ description: 'Deudores con vencido que no están en el catálogo: sin correo' }),
  })
  .openapi('ResultadoRecordatorios');

export const ResultadoMarcarPagadas = z
  .object({
    creados: z.number().int(),
    monto: z.number().int(),
    omitidos: z.array(z.object({ id: uuid, motivo: z.string() })),
  })
  .openapi('ResultadoMarcarPagadas');

const movimientoFlujo = z.object({
  fecha: dia,
  monto: z.number().int(),
  categoria: z.enum(['cobro', 'pago', 'iva', 'gasto']),
  concepto: z.string(),
  estimado: z.boolean().optional(),
});

export const FlujoReal = z
  .object({
    meses: z.array(
      z.object({
        periodo: z.string(),
        cobrado: z.number().int(),
        pagado: z.number().int(),
        gastos: z.number().int(),
        neto: z.number().int(),
      }),
    ),
    totales: z.object({
      cobrado: z.number().int(),
      pagado: z.number().int(),
      gastos: z.number().int(),
      neto: z.number().int(),
    }),
  })
  .openapi('FlujoReal');

const cuentaSaldo = z.object({ id: uuid, nombre: z.string(), saldo: z.number().int() });

export const ProyeccionCaja = z
  .object({
    hoy: dia,
    saldoInicial: z.number().int(),
    cuentas: z.array(cuentaSaldo),
    semanas: z.array(
      z.object({
        desde: dia,
        hasta: dia,
        entradas: z.number().int(),
        salidas: z.object({
          pagos: z.number().int(),
          iva: z.number().int(),
          gastos: z.number().int(),
          total: z.number().int(),
        }),
        neto: z.number().int(),
        saldo: z.number().int(),
        movimientos: z.array(movimientoFlujo),
      }),
    ),
    fuera: z.object({ entradas: z.number().int(), salidas: z.number().int() }),
    avisos: z.array(z.string()),
  })
  .openapi('ProyeccionCaja');

const resultadoPeriodo = z.object({
  desde: dia,
  hasta: dia,
  ventas: z.number().int(),
  compras: z.number().int(),
  gastos: z.number().int(),
  resultado: z.number().int(),
});

export const ResumenFinanzas = z
  .object({
    hoy: dia,
    porCobrar: z.object({
      total: z.number().int(),
      vencido: z.number().int(),
      documentos: z.number().int(),
    }),
    porPagar: z.object({
      total: z.number().int(),
      vencido: z.number().int(),
      documentos: z.number().int(),
    }),
    saldoCuentas: z.number().int(),
    cuentas: z.array(cuentaSaldo),
    iva: z.object({
      mes: nulo(
        z.object({
          periodo: z.string(),
          aPagar: z.number().int(),
          fechaPago: dia,
          enCurso: z.boolean(),
        }),
      ),
      anterior: nulo(z.object({ periodo: z.string(), aPagar: z.number().int(), fechaPago: dia })),
    }),
    resultado: z.object({ mes: resultadoPeriodo, anio: resultadoPeriodo }),
    avisos: z.array(z.string()),
  })
  .openapi('ResumenFinanzas');

const movimientoLeido = z.object({
  fecha: dia,
  glosa: z.string(),
  documento: nulo(z.string()),
  monto: z.number().int().openapi({ description: 'Abono positivo, cargo negativo' }),
  saldo: nulo(z.number().int()),
});

const mapeoCartola = z.object({
  filaEncabezado: z.number().int(),
  columnas: z.object({
    fecha: z.number().int().optional(),
    glosa: z.number().int().optional(),
    documento: z.number().int().optional(),
    cargo: z.number().int().optional(),
    abono: z.number().int().optional(),
    monto: z.number().int().optional(),
    saldo: z.number().int().optional(),
  }),
  fechas: z.enum(['dma', 'mda']),
  centavos: z.boolean(),
  invertirSigno: z.boolean(),
});

export const VistaPreviaCartola = z
  .object({
    lectorPropio: z.enum(['mt940', 'santander']).nullable(),
    filas: z.array(z.array(z.string())),
    guardado: mapeoCartola.nullable(),
    sugerido: mapeoCartola.nullable(),
  })
  .openapi('VistaPreviaCartola');

export const ResultadoCartola = z
  .object({
    simulado: z.boolean(),
    formato: z.enum(['mt940', 'tabla', 'santander', 'columnas', 'fintoc']),
    movimientos: z.number().int(),
    nuevos: z.number().int(),
    duplicados: z
      .number()
      .int()
      .openapi({ description: 'Ya estaban en otra cartola de la cuenta' }),
    desde: dia,
    hasta: dia,
    abonos: z.number().int(),
    cargos: z.number().int(),
    saldoInicial: nulo(z.number().int()),
    saldoFinal: nulo(z.number().int()),
    avisos: z.array(z.string()),
    muestra: z.array(movimientoLeido),
    cartolaId: nulo(uuid),
  })
  .openapi('ResultadoCartola');

export const Cartola = z
  .object({
    id: uuid,
    emisorId: uuid,
    cuentaId: uuid,
    cuenta: z.object({ id: uuid, nombre: z.string() }),
    formato: z.string(),
    archivoNombre: z.string(),
    archivoSha256: z.string(),
    desde: dia,
    hasta: dia,
    saldoInicial: nulo(z.number().int()),
    saldoFinal: nulo(z.number().int()),
    movimientos: z.number().int(),
    nuevos: z.number().int(),
    duplicados: z.number().int(),
    pendientes: z.number().int(),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    createdAt: instante,
  })
  .openapi('Cartola');

export const MovimientoBancario = z
  .object({
    id: uuid,
    emisorId: uuid,
    cuentaId: uuid,
    cartolaId: uuid,
    cuenta: z.object({ id: uuid, nombre: z.string() }).optional(),
    fecha: dia,
    glosa: z.string(),
    documento: nulo(z.string()),
    monto: z.number().int(),
    saldo: nulo(z.number().int()),
    huella: z.string(),
    estado: z.enum(['pendiente', 'conciliado', 'ignorado']),
    pagoId: nulo(uuid),
    gastoId: nulo(uuid),
    traspasoId: nulo(uuid),
    creadoAlConciliar: z.boolean(),
    nota: nulo(z.string()),
    conciliadoEn: nulo(instante),
    pago: nulo(
      z.object({
        id: uuid,
        sentido: z.string(),
        monto: z.number().int(),
        anuladoEn: nulo(instante),
      }),
    ).optional(),
    gasto: nulo(
      z.object({ id: uuid, descripcion: z.string(), categoria: nulo(z.string()) }),
    ).optional(),
    createdAt: instante,
  })
  .openapi('MovimientoBancario');

const totalEstado = z.object({ movimientos: z.number().int(), monto: z.number().int() });

export const PaginaMovimientosBancarios = z
  .object({
    data: z.array(MovimientoBancario),
    next_cursor: nulo(uuid),
    totales: z.object({ pendiente: totalEstado, conciliado: totalEstado, ignorado: totalEstado }),
  })
  .openapi('PaginaMovimientosBancarios');

export const ReglaConciliacion = z
  .object({
    id: uuid,
    emisorId: uuid,
    patron: z.string(),
    sentido: z.enum(['abono', 'cargo']),
    accion: z.enum(['gasto', 'traspaso', 'ignorar']),
    categoria: nulo(z.string()),
    descripcion: nulo(z.string()),
    cuentaDestinoId: nulo(uuid),
    usos: z.number().int(),
    createdAt: instante,
  })
  .openapi('ReglaConciliacion');

const sugerencia = z.object({
  tipo: z.enum(['documentos', 'pago', 'regla']),
  puntaje: z.number().int().openapi({ description: '0 a 100' }),
  motivos: z.array(z.string()),
  documentos: z
    .array(
      z.object({
        id: uuid,
        monto: z.number().int(),
        tipoDte: z.number().int(),
        folio: z.number().int(),
        saldo: z.number().int(),
        vencimiento: dia,
      }),
    )
    .optional(),
  contraparte: z.string().optional(),
  pagoId: uuid.optional(),
  pago: z
    .object({
      id: uuid,
      sentido: z.enum(['cobro', 'pago']),
      fecha: dia,
      monto: z.number().int(),
      cuentaId: nulo(uuid),
      contraparte: nulo(z.string()),
    })
    .optional(),
  regla: ReglaConciliacion.optional(),
});

export const SugerenciasConciliacion = z
  .object({
    pendientes: z.number().int(),
    data: z.array(z.object({ movimiento: MovimientoBancario, sugerencias: z.array(sugerencia) })),
  })
  .openapi('SugerenciasConciliacion');

export const ResultadoReglas = z
  .object({ aplicados: z.number().int(), errores: z.array(z.string()) })
  .openapi('ResultadoReglas');

export const CuadraturaCuenta = z
  .object({
    cuenta: z.object({ id: uuid, nombre: z.string() }),
    saldoAplicacion: z.number().int(),
    banco: nulo(z.object({ saldo: z.number().int(), fecha: dia })),
    pendientes: z.object({ movimientos: z.number().int(), monto: z.number().int() }),
    diferencia: nulo(z.number().int()).openapi({ description: 'Aplicación menos banco' }),
  })
  .openapi('CuadraturaCuenta');

export const FuentesBancarias = z
  .object({ fintoc: z.object({ habilitado: z.boolean() }) })
  .openapi('FuentesBancarias');

export const ConexionFintoc = z
  .object({ conectada: z.literal(true), accountId: z.string() })
  .openapi('ConexionFintoc');
const tipoCuentaContable = z.enum(['activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto']);

export const CuentaContable = z
  .object({
    id: uuid,
    emisorId: uuid,
    codigo: z.string(),
    nombre: z.string(),
    tipo: tipoCuentaContable,
    imputable: z.boolean(),
    sistema: nulo(z.string()).openapi({ description: 'Rol que usan las reglas de asiento' }),
    activa: z.boolean(),
    codigoSii: nulo(z.string()).openapi({
      description:
        'Código del clasificador SII de las DJ 1847 y 1926; en una cuenta propia, null hereda el de su cuenta madre',
    }),
    conceptoSii: nulo(z.number().int()).openapi({
      description: 'Código de concepto de la DJ 1847 (cuentas de resultado)',
    }),
    nombreOficial: nulo(z.string()).openapi({ description: 'Nombre en el plan global' }),
    baseCodigo: nulo(z.string()).openapi({
      description: 'Cuenta del plan base de la que viene; null en las cuentas propias',
    }),
    createdAt: instante,
    updatedAt: instante,
  })
  .openapi('CuentaContable');

export const CuentaPlan = CuentaContable.extend({
  nivel: z.number().int(),
  lineas: z.number().int().openapi({ description: 'Líneas de asientos vigentes en la cuenta' }),
  codigoSiiEfectivo: nulo(z.string()).openapi({
    description: 'El código SII propio o el heredado de la cuenta madre',
  }),
  conceptoSiiEfectivo: nulo(z.number().int()),
  heredado: z.boolean().openapi({ description: 'El código SII viene de una cuenta madre' }),
  sinCodigoSii: z.boolean().openapi({
    description:
      'Recibe asientos y le falta un código SII de detalle (o el concepto, si es de resultado)',
  }),
}).openapi('CuentaPlan');

const conflictoPlan = z.object({ codigo: z.string(), nombre: z.string(), motivo: z.string() });

export const VersionPlanCuentas = z
  .object({
    version: nulo(z.number().int()).openapi({ description: 'Versión aplicada a la empresa' }),
    vigente: z.number().int(),
    cambios: z.array(z.object({ version: z.number().int(), cambios: z.array(z.string()) })),
    cuentasNuevas: z.number().int(),
    cuentasCorregidas: z.number().int(),
    conflictos: z.array(conflictoPlan),
  })
  .openapi('VersionPlanCuentas');

export const ResultadoPlanBase = z
  .object({
    version: z.number().int(),
    cuentas: z.number().int().openapi({ description: 'Cuentas agregadas' }),
    actualizadas: z.number().int().openapi({ description: 'Cuentas con códigos corregidos' }),
    categorias: z.number().int(),
    conflictos: z.array(conflictoPlan),
  })
  .openapi('ResultadoPlanBase');

export const ConfigContable = z
  .object({
    regimen: nulo(z.enum(['semi_integrado', 'pro_pyme', 'pro_pyme_transparente'])).openapi({
      description: '14 A semi integrado, 14 D N°3 Pro Pyme general o 14 D N°8 transparente',
    }),
    planVersion: nulo(z.number().int()),
    dj1847Obligatoria: z.boolean(),
  })
  .openapi('ConfigContable');

export const ProveedorContable = z
  .object({
    rut: z.string(),
    nombre: z.string(),
    documentos: z.number().int(),
    cuenta: nulo(z.object({ id: uuid, codigo: z.string(), nombre: z.string() })),
  })
  .openapi('ProveedorContable');

export const ClasificadorSii = z
  .object({
    codigos: z.array(z.object({ codigo: z.string(), nombre: z.string() })),
    conceptos: z.array(
      z.object({
        codigo: z.number().int(),
        grupo: z.enum(['ingresos', 'costo_directo', 'gastos']),
        nombre: z.string(),
      }),
    ),
  })
  .openapi('ClasificadorSii');

const cuentaResumen = z.object({ id: uuid, codigo: z.string(), nombre: z.string() });

export const CategoriaContable = z
  .object({
    categoria: z.string(),
    nombre: z.string(),
    usos: z.number().int(),
    cuenta: nulo(cuentaResumen),
  })
  .openapi('CategoriaContable');

export const Asiento = z
  .object({
    id: uuid,
    emisorId: uuid,
    numero: z.number().int(),
    fecha: dia,
    glosa: z.string(),
    origen: z.enum([
      'venta',
      'compra',
      'cobro',
      'pago',
      'gasto',
      'traspaso',
      'manual',
      'apertura',
      'cierre',
    ]),
    origenId: nulo(uuid),
    firma: nulo(z.string()),
    anuladoEn: nulo(instante),
    anuladoMotivo: nulo(z.string()),
    createdByTipo: actor,
    createdById: nulo(z.string()),
    createdAt: instante,
    debe: z.number().int(),
    haber: z.number().int(),
    lineas: z.array(
      z.object({
        id: uuid,
        asientoId: uuid,
        cuentaId: uuid,
        cuenta: cuentaResumen,
        debe: z.number().int(),
        haber: z.number().int(),
        glosa: nulo(z.string()),
      }),
    ),
  })
  .openapi('Asiento');

export const ResultadoContabilizar = z
  .object({
    creados: z.number().int(),
    rehechos: z.number().int(),
    anulados: z.number().int(),
    sinCambios: z.number().int(),
    errores: z.array(z.string()),
    desde: dia.optional().openapi({
      description: 'Presente si el rango tocaba un periodo cerrado: desde dónde se contabilizó.',
    }),
  })
  .openapi('ResultadoContabilizar');

export const CierresContables = z
  .object({
    cerradoHasta: dia.nullable(),
    cierres: z.array(z.object({ id: uuid, hasta: dia, creadoEn: z.string().datetime() })),
    aniosCerrados: z.array(
      z.object({ anio: z.number().int(), asientoId: uuid, numero: z.number().int() }),
    ),
  })
  .openapi('CierresContables');

export const ResultadoCierrePeriodo = z
  .object({ id: uuid, hasta: dia, contabilizado: ResultadoContabilizar })
  .openapi('ResultadoCierrePeriodo');

export const ResultadoReabrirPeriodo = z
  .object({
    reabiertoDesde: dia,
    cerradoHasta: dia.nullable(),
    asientosAnulados: z.number().int(),
  })
  .openapi('ResultadoReabrirPeriodo');

export const ResultadoCierreAnual = z
  .object({
    anio: z.number().int(),
    resultado: z
      .number()
      .int()
      .openapi({ description: 'Utilidad (positiva) o pérdida (negativa).' }),
    asientoCierre: z.number().int(),
    asientoApertura: z.number().int().nullable(),
    cerradoHasta: dia,
    contabilizado: ResultadoContabilizar,
  })
  .openapi('ResultadoCierreAnual');

const columnasBalance = {
  debe: z.number().int(),
  haber: z.number().int(),
  deudor: z.number().int(),
  acreedor: z.number().int(),
  activo: z.number().int(),
  pasivo: z.number().int(),
  perdida: z.number().int(),
  ganancia: z.number().int(),
};

export const BalanceOchoColumnas = z
  .object({
    desde: dia,
    hasta: dia,
    filas: z.array(
      z.object({
        id: uuid,
        codigo: z.string(),
        nombre: z.string(),
        tipo: tipoCuentaContable,
        ...columnasBalance,
      }),
    ),
    sumas: z.object(columnasBalance),
    resultado: z.object({ utilidad: z.number().int(), perdida: z.number().int() }),
    totales: z.object(columnasBalance),
    cuadra: z.boolean(),
  })
  .openapi('BalanceOchoColumnas');

export const ReporteDj1847 = z
  .object({
    anio: z.number().int(),
    desde: dia,
    hasta: dia,
    regimen: nulo(z.enum(['semi_integrado', 'pro_pyme', 'pro_pyme_transparente'])),
    obligatoria: z
      .boolean()
      .openapi({ description: 'La empresa está en el semi integrado (14 A)' }),
    filas: z.array(
      z.object({
        id: uuid,
        codigo: z.string(),
        nombre: z.string(),
        tipo: tipoCuentaContable,
        ...columnasBalance,
        codigoSii: nulo(z.string()),
        conceptoSii: nulo(z.number().int()),
      }),
    ),
    porCodigoSii: z.array(
      z.object({
        codigoSii: z.string(),
        nombre: z.string(),
        deudor: z.number().int(),
        acreedor: z.number().int(),
      }),
    ),
    faltantes: z.array(
      z.object({ id: uuid, codigo: z.string(), nombre: z.string(), motivo: z.string() }),
    ),
    sumas: z.object(columnasBalance),
    resultado: z.object({ utilidad: z.number().int(), perdida: z.number().int() }),
    totales: z.object(columnasBalance),
    cuadra: z.boolean(),
    listo: z
      .boolean()
      .openapi({ description: 'Cuadra y ninguna cuenta con movimientos le falta código' }),
  })
  .openapi('ReporteDj1847');

const grupoResultados = z.object({
  codigo: z.string(),
  nombre: z.string(),
  cuentas: z.array(
    z.object({ id: uuid, codigo: z.string(), nombre: z.string(), monto: z.number().int() }),
  ),
  total: z.number().int(),
});

export const EstadoResultados = z
  .object({
    desde: dia,
    hasta: dia,
    ingresos: z.array(grupoResultados),
    gastos: z.array(grupoResultados),
    totalIngresos: z.number().int(),
    totalGastos: z.number().int(),
    resultado: z.number().int(),
  })
  .openapi('EstadoResultados');

export const LibroMayor = z
  .object({
    desde: dia,
    hasta: dia,
    cuentas: z.array(
      z.object({
        cuenta: z.object({
          id: uuid,
          codigo: z.string(),
          nombre: z.string(),
          tipo: tipoCuentaContable,
        }),
        saldoInicial: z.number().int(),
        movimientos: z.array(
          z.object({
            fecha: dia,
            numero: z.number().int(),
            glosa: z.string(),
            debe: z.number().int(),
            haber: z.number().int(),
            saldo: z.number().int(),
          }),
        ),
        debe: z.number().int(),
        haber: z.number().int(),
        saldoFinal: z.number().int(),
        truncado: z.boolean(),
      }),
    ),
  })
  .openapi('LibroMayor');

export const LibroDiario = z
  .object({
    desde: dia,
    hasta: dia,
    asientos: z.array(Asiento),
    debe: z.number().int(),
    haber: z.number().int(),
    truncado: z.boolean(),
  })
  .openapi('LibroDiario');
