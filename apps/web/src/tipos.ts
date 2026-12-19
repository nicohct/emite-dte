/** Formas de las respuestas de la API que usa la interfaz (fechas como texto ISO). */

export interface Pagina<T> {
  data: T[];
  next_cursor: string | null;
}

export interface Emisor {
  id: string;
  rut: string;
  razonSocial: string;
  giro: string;
  direccion: string;
  comuna: string;
  ciudad: string;
  ambiente: 'certificacion' | 'produccion';
  nroResolucion: number;
  fechaResolucion: string | null;
  actecos: number[];
  telefono: string | null;
  email: string | null;
  casillaIntercambio: string | null;
  oficinaSii: string | null;
  updatedAt: string;
}

export interface Direccion {
  id?: string;
  direccion: string;
  comuna: string;
  ciudad?: string;
  esPrincipal?: boolean;
}

export interface Contacto {
  id?: string;
  nombre: string;
  email?: string | null;
  telefono?: string | null;
  cargo?: string | null;
}

export interface CorreoDte {
  id: string;
  email: string;
  origen: 'manual' | 'csv' | 'importacion' | 'sii' | 'documento';
  activo: boolean;
  createdAt: string;
}

export interface Empresa {
  id: string;
  /** Null sólo en un proveedor extranjero, que lleva `idExtranjero`. */
  rut: string | null;
  idExtranjero: string | null;
  razonSocial: string;
  giro: string | null;
  esCliente: boolean;
  esProveedor: boolean;
  tipoCliente: 'empresa' | 'consumidor_final';
  codigoPais: string;
  /** El primer correo DTE activo (lectura). */
  emailDte: string | null;
  correosDte: CorreoDte[];
  condicionPago: 'contado' | 'credito';
  diasCredito: number;
  notas: string | null;
  activo: boolean;
  direcciones: Direccion[];
  contactos: Contacto[];
}

export interface Producto {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  tipo: 'bien' | 'servicio';
  unidad: string;
  precioNeto: number;
  exento: boolean;
  impuestoAdicionalCodigo: number | null;
  categoria: string | null;
  activo: boolean;
  origen: 'manual' | 'csv' | 'historial';
  fusionadoEnId: string | null;
  controlaStock: boolean;
  stock: number;
  costoPromedio: number;
  uso?: { documentos: number; cantidad: number; ultimaVez: string | null; clientes: number };
  /** Sólo en el detalle. */
  movimientosInventario?: number;
  precios?: Array<{ precioNeto: number; vigenteDesde: string }>;
}

export interface GrupoDuplicados {
  motivo: 'nombre' | 'codigo';
  clave: string;
  productos: Producto[];
}

export interface ReceptorSnapshot {
  rut: string;
  razonSocial: string;
  giro?: string;
  direccion?: string;
  comuna?: string;
  ciudad?: string;
  contacto?: string;
  correo?: string;
}

export type EstadoDte =
  | 'borrador'
  | 'emitido'
  | 'enviado_sii'
  | 'aceptado'
  | 'aceptado_reparos'
  | 'rechazado'
  | 'folio_anulado'
  | 'anulado'
  | 'importado'
  | 'descartado';

export type OrigenDte = 'propio' | 'SISTEMA_ANTERIOR' | 'SII_GRATUITO' | 'otro';

export interface DteListado {
  id: string;
  ambiente: 'certificacion' | 'produccion';
  origen: OrigenDte;
  tipoDte: number;
  folio: number | null;
  fechaEmision: string;
  fechaVencimiento: string | null;
  formaPago: number;
  receptorId: string | null;
  receptorSnapshot: ReceptorSnapshot;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
  estado: EstadoDte;
  estadoSii: string | null;
  estadoSiiDetalle: string | null;
  trackId: string | null;
  enviadoReceptorEn: string | null;
  /** Acuse de recibo o reclamo del cliente, según el Registro de Ventas del SII. */
  acuseReciboEn: string | null;
  reclamadoEn: string | null;
  createdAt: string;
}

export interface DteDetalle extends DteListado {
  emitido: boolean;
  cotizacionId: string | null;
  cotizacion: { id: string; numero: number } | null;
  tieneSobreSii: boolean;
  tieneSobreCliente: boolean;
  descuentoGlobalPct: number | null;
  descuentoGlobalMonto: number | null;
  indTraslado: number | null;
  tipoDespacho: number | null;
  /** Datos del traslado (Res. Ex. SII 144/2026), con sus marcas «Diferido»/«Sin Dato». */
  transporte: Partial<Record<string, string>> | null;
  observaciones: string | null;
  items: Array<{
    nroLinea: number;
    productoId: string | null;
    codigo: string | null;
    nombre: string;
    descripcion: string | null;
    cantidad: number;
    unidad: string | null;
    precioUnitario: number;
    descuentoPct: number | null;
    descuentoMonto: number | null;
    monto: number;
    exento: boolean;
  }>;
  referencias: Array<{
    nroLinea: number;
    tipoDocRef: string;
    folioRef: string;
    fechaRef: string;
    codigoRef: number | null;
    razon: string | null;
  }>;
  envios: Array<{
    id: string;
    trackId: string | null;
    estado: string;
    intentos: number;
    ultimoError: string | null;
    enviadoEn: string | null;
    resueltoEn: string | null;
    glosa: string | null;
  }>;
}

export interface EventoDte {
  id: string;
  tipo: string;
  payload: Record<string, unknown> | null;
  actorTipo: string;
  ocurridoEn: string;
}

export interface CafPublico {
  id: string;
  tipoDte: number;
  folioDesde: number;
  folioHasta: number;
  folioSiguiente: number;
  disponibles: number;
  fechaAutorizacion: string;
  /** Último día en que el SII acepta un DTE firmado con este CAF (6 meses desde la autorización). */
  venceEl: string;
  vencido: boolean;
  estado: string;
}

export interface ResumenFolios {
  tipoDte: number;
  disponibles: number;
  cafs: CafPublico[];
}

export interface VecinoFolio {
  folio: number;
  fecha: string | null;
}

export interface HuecoFolios {
  desde: number;
  hasta: number;
  cantidad: number;
  estado: 'sin_explicar' | 'anulado' | 'asignado_sin_documento';
  anulacion: { loteId: string; fechaAnulacionSii: string | null; motivo: string } | null;
  anterior: VecinoFolio | null;
  siguiente: VecinoFolio | null;
}

export interface ContinuidadFolios {
  tipoDte: number;
  desde: number;
  hasta: number | null;
  usados: number;
  anulados: number;
  sinExplicar: number;
  huecos: HuecoFolios[];
}

export interface Certificado {
  id: string;
  rutTitular: string;
  nombreTitular: string;
  vigenteDesde: string;
  vigenteHasta: string;
  activo: boolean;
}

/** Configuración de una plantilla del PDF (la misma forma que `esquemaPlantillaConfig` de la API). */
export type BasePlantilla = 'clasica' | 'compacta' | 'destacada';
export type BordePlantilla = 'ninguno' | 'fino' | 'grueso' | 'redondeado';
export type LineasInteriores = 'horizontales' | 'verticales' | 'todos' | 'ninguno';

export interface PlantillaConfig {
  base: BasePlantilla;
  pagina: {
    papel: 'carta' | 'oficio';
    margenMm: number;
    fuente: 'sans' | 'serif' | 'condensada' | 'mono';
    tamanoBase: number;
    colorTexto: string;
    colorPrimario: string;
    colorSuave: string;
    colorLineas: string;
  };
  logo: {
    dataUrl?: string;
    altoMm: number;
    anchoMaxMm: number;
    posicion: 'arriba' | 'izquierda' | 'centro';
    margenAbajoMm: number;
    margenDerechaMm: number;
  };
  encabezado: {
    tamanoNombre: number;
    tamanoGiro: number;
    tamanoDatos: number;
    mostrarGiro: boolean;
    mostrarDireccion: boolean;
    mostrarContacto: boolean;
    esquinasRecuadro: 'redondeadas' | 'rectas';
  };
  receptor: {
    diseno: 'tabla' | 'dos-columnas' | 'bloque';
    borde: BordePlantilla;
    fondo: boolean;
    titulo?: string;
    mostrarGiro: boolean;
    mostrarContacto: boolean;
  };
  detalle: {
    mostrarCodigo: boolean;
    mostrarUnidad: boolean;
    mostrarDescripcion: boolean;
    titulos: {
      codigo: string;
      detalle: string;
      cantidad: string;
      unidad: string;
      precio: string;
      descuento: string;
      total: string;
    };
    colorEncabezado?: string;
    colorTextoEncabezado: string;
    filasAlternas: boolean;
    bordes: LineasInteriores;
    alto: 'contenido' | 'hasta-pie';
    contorno: BordePlantilla;
    descuento: 'bajo-precio' | 'columna';
    formatoDescuento: 'monto' | 'porcentaje' | 'ambos';
    tamanoLetra: number;
  };
  referencias: {
    ubicacion: 'junto-totales' | 'bajo-detalle' | 'sobre-detalle';
    titulo?: string;
    contorno: BordePlantilla;
    bordes: LineasInteriores;
    colorEncabezado?: string;
    colorTextoEncabezado?: string;
    tamanoLetra: number;
    titulos: { documento: string; folio: string; fecha: string; razon: string };
    mostrarFecha: boolean;
    razon: 'si-hay' | 'siempre' | 'nunca';
  };
  totales: {
    anchoMm: number;
    borde: 'ninguno' | 'linea' | 'recuadro';
    fondo: boolean;
    totalDestacado: boolean;
    mostrarEnLetras: boolean;
  };
  textos: { bloques: BloqueTexto[] };
  timbre: {
    acuse: 'debajo' | 'al-lado';
    bordeAcuse: BordePlantilla;
  };
}

export interface BloqueTexto {
  ubicacion: 'bajo-encabezado' | 'sobre-detalle' | 'junto-totales' | 'pie';
  /** Tipos de documento donde aparece; vacío: en todos. */
  tipos: number[];
  titulo?: string;
  contenido: string;
  borde: BordePlantilla;
  fondo: boolean;
}

export interface CapacidadPlantilla {
  carta: number;
  oficio: number;
  version: string;
}

export interface Plantilla {
  id: string;
  emisorId: string;
  nombre: string;
  config: PlantillaConfig;
  capacidad: CapacidadPlantilla | null;
  updatedAt: string;
}

export interface PlantillasEmisor {
  emisorId: string;
  predeterminadaId: string;
  porTipo: Record<string, string>;
  plantillas: Plantilla[];
}

export interface ResultadoImportacion {
  filas: number;
  creadas: number;
  actualizadas: number;
  fusionadas?: number;
  errores: Array<{ fila: number; mensaje: string }>;
  simulado: boolean;
}

export type Rol = 'admin' | 'emisor' | 'consulta';

/** Respuesta de GET /auth/yo para una sesión de usuario. */
export interface Yo {
  tipo: 'usuario';
  usuario: { id: string; email: string; nombre: string; rol: Rol };
  debeCambiarClave: boolean;
  alcances: string[];
  /** Admin con conector configurado: se muestra la sección «Conector». */
  conector: boolean;
}

export interface Usuario {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  debeCambiarClave: boolean;
  bloqueadoHasta: string | null;
  ultimoAcceso: string | null;
  createdAt: string;
}

export type AlcanceApiKey =
  'dte:leer' | 'dte:emitir' | 'cotizaciones:escribir' | 'catalogo:leer' | 'catalogo:escribir';

export interface ApiKey {
  id: string;
  emisorId: string;
  nombre: string;
  prefijo: string;
  alcances: AlcanceApiKey[];
  activo: boolean;
  ultimoUsoEn: string | null;
  ultimoUsoIp: string | null;
  revocadaEn: string | null;
  createdAt: string;
}

export type EventoWebhook =
  | 'dte.emitido'
  | 'dte.enviado_sii'
  | 'dte.aceptado'
  | 'dte.rechazado'
  | 'dte.correo_enviado'
  | 'cotizacion.facturada';

export interface Webhook {
  id: string;
  emisorId: string;
  url: string;
  descripcion: string | null;
  eventos: EventoWebhook[];
  activo: boolean;
  creadoPorId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEntrega {
  id: string;
  webhookId: string;
  evento: string;
  dteId: string | null;
  cuerpo: string;
  estado: 'pendiente' | 'entregada' | 'fallida';
  intentos: number;
  proximoIntentoEn: string;
  ultimoStatus: number | null;
  ultimoError: string | null;
  ultimaRespuesta: string | null;
  entregadaEn: string | null;
  createdAt: string;
}

/** Un documento de `POST /dtes/importar`. Con `simulado`, «importado» es «se importará». */
export interface DocumentoImportado {
  archivo: string;
  tipoDte: number | null;
  folio: number | null;
  fechaEmision: string | null;
  receptor: { rut: string; razonSocial: string } | null;
  montoTotal: number | null;
  ambiente: 'certificacion' | 'produccion' | null;
  sobre: 'sii' | 'cliente' | null;
  origen: 'SISTEMA_ANTERIOR' | 'SII_GRATUITO' | 'otro' | null;
  resultado: 'importado' | 'ya_importado' | 'error';
  dteId: string | null;
  sobreAgregado: boolean;
  catalogo: {
    empresa: 'creada' | 'actualizada' | 'sin_cambios' | null;
    productosCreados: string[];
    productosActualizados: string[];
  };
  errores: string[];
  advertencias: string[];
}

export interface ResultadoImportacionDte {
  archivo: string;
  simulado: boolean;
  documentos: DocumentoImportado[];
  errores: Array<{ archivo: string; mensaje: string }>;
  resumen: {
    documentos: number;
    importados: number;
    yaImportados: number;
    conError: number;
    empresasCreadas: number;
    empresasActualizadas: number;
    productosCreados: number;
    productosActualizados: number;
  };
}

export interface ConsultaEmisorSii {
  contribuyente: {
    rut: string;
    razonSocial: string;
    giro: string;
    actecos: number[];
    direccion: string;
    comuna: string;
    ciudad: string;
    nroResolucion: number | null;
    fechaResolucion: string | null;
  };
  autorizado: {
    rut: string;
    razonSocial: string;
    nroResolucion: number | null;
    fechaResolucion: string | null;
    correoIntercambio: string | null;
  } | null;
  certificado: {
    rutTitular: string;
    nombreTitular: string;
    vigenteDesde: string;
    vigenteHasta: string;
  };
  emisorExistenteId: string | null;
}

export interface ContadoresTarea {
  tramos: number;
  documentos: number;
  importados: number;
  yaImportados: number;
  conError: number;
}

export interface TareaSii {
  id: string;
  emisorId: string;
  tipo: 'respaldo' | 'casillas' | 'registro' | 'timbraje' | 'anulacion';
  estado: 'pendiente' | 'en_curso' | 'completada' | 'error';
  parametros: Record<string, unknown>;
  avance: {
    etapa?: 'emitidos' | 'recibidos' | 'casillas' | 'registro';
    emitidos?: ContadoresTarea;
    recibidos?: ContadoresTarea;
    casillas?: {
      clientes: number;
      consultados: number;
      agregadas: number;
      yaEstaban: number;
      sinCasilla: number;
      conError: number;
    };
    registro?: { meses: number; mesesListos: number; consultas: number; conError: number };
    timbraje?: {
      modo: 'solicitar' | 'recuperar';
      tipoDte: number;
      pedidos: number | null;
      otorgados: number;
      cafs: Array<{ cafId: string; desde: number; hasta: number }>;
    };
    anulacion?: {
      tipoDte: number;
      desde: number;
      hasta: number;
      anulados: number;
      yaAnulados: number;
      rechazados: number;
    };
  };
  detalle: Array<{
    etapa: 'emitidos' | 'recibidos' | 'casillas' | 'registro' | 'timbraje' | 'anulacion';
    referencia: string;
    mensaje: string;
  }>;
  errorCodigo: string | null;
  errorMensaje: string | null;
  iniciadaEn: string | null;
  terminadaEn: string | null;
  createdAt: string;
}

/** Folios de un tipo según el SII (ADR-028). */
export interface FoliosSii {
  tipoDte: number;
  ambiente: 'certificacion' | 'produccion';
  tope: {
    maxAutor: number | null;
    foliosDisp: number | null;
    sinTope: boolean;
    bloqueado: boolean;
  };
  sinUsar: Array<{
    desde: number;
    hasta: number;
    cantidad: number | null;
    fecha: string | null;
    anulables: Array<{ desde: number; hasta: number }>;
    /** Rango timbrado con otro sistema: Emite DTE sólo conoce de él lo importado. */
    otroSistema: boolean;
  }>;
  anuladosSemestre: number;
}

export interface Recibido {
  id: string;
  emisorId: string;
  ambiente: 'certificacion' | 'produccion';
  origen: 'correo' | 'sii';
  rutEmisor: string;
  razonSocialEmisor: string;
  tipoDte: number;
  folio: number;
  fechaEmision: string;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
  firmaValida: boolean;
  timbreValido: boolean;
  errores: string[];
  recibidoEn: string;
  plazoReclamo: string;
  diasParaReclamar: number;
  estado: 'pendiente' | 'aceptado' | 'reclamado';
  estadoNota: string | null;
  estadoEn: string | null;
  correoDe: string | null;
  tieneAcuse: boolean;
  acuseEnviadoEn: string | null;
  acuseA: string | null;
  acuseError: string | null;
  /** Última acción que el SII tiene registrada; con ella la decisión ya no se deshace. */
  siiAccion: AccionSii | null;
  siiConsultadoEn: string | null;
  /** Orden de compra nuestra que cubre (ADR-026). */
  ordenCompraId: string | null;
}

/** Acciones del Registro de Aceptación o Reclamo del SII (WSRECLAMO). */
export type AccionSii = 'ACD' | 'ERM' | 'RCD' | 'RFP' | 'RFT';

export interface RecibidoDetalle extends Recibido {
  ordenCompra: { id: string; numero: number; estado: EstadoOrdenCompra; moneda: string } | null;
  impuestosAdicionales: Array<{ tipo: number; tasa?: number; monto: number }>;
  lineasEn: string | null;
  items: Array<{
    id: string;
    nroLinea: number;
    codigo: string | null;
    nombre: string;
    descripcion: string | null;
    cantidad: number | null;
    unidad: string | null;
    precioUnitario: number | null;
    descuentoPct: number | null;
    descuentoMonto: number | null;
    monto: number;
    exento: boolean;
  }>;
  referencias: Array<{
    id: string;
    nroLinea: number;
    tipoDocRef: string;
    folioRef: string;
    fechaRef: string | null;
    codigoRef: number | null;
    razon: string | null;
  }>;
  siiEventos: Array<{
    accion: string;
    glosa: string;
    rutResponsable: string;
    fecha: string;
  }> | null;
  tramitesSii: Array<{
    id: string;
    accion: AccionSii;
    codigoSii: number | null;
    glosa: string;
    resultado: 'registrado' | 'ya_registrado' | 'reintentar' | 'rechazado' | 'sin_respuesta';
    nota: string | null;
    createdAt: string;
  }>;
}

export interface PasosPuestaEnMarcha {
  emisores: Array<{
    id: string;
    rut: string;
    razonSocial: string;
    ambiente: 'certificacion' | 'produccion';
    certificado: { nombreTitular: string; vigenteHasta: string } | null;
    tiposConCaf: number[];
    plantillaGuardada: boolean;
  }>;
}

export interface DteSinXml {
  id: string;
  tipoDte: number;
  folio: number;
  fechaEmision: string;
  receptorRut: string;
  receptorRazonSocial: string;
  montoExento: number;
  montoNeto: number;
  iva: number;
  montoTotal: number;
  fuente: string;
  etiqueta: string;
}

export interface ResultadoImportacionSinXml {
  simulado: boolean;
  archivos: Array<{
    nombre: string;
    documentos: number;
    omitidas: number;
    errores: Array<{ linea: number; motivo: string }>;
  }>;
  nuevos: number;
  yaConXml: number;
  yaSinXml: number;
  duplicados: number;
  porTipo: Record<string, { nuevos: number; desde: number; hasta: number }>;
  avisos: string[];
}

/** Cuántas líneas ocupa lo que se está emitiendo y cuántas caben en la plantilla de su tipo. */
export interface EstimacionLineas {
  plantilla: { id: string; nombre: string } | null;
  papel: 'carta' | 'oficio';
  ocupa: number;
  capacidad: { carta: number; oficio: number } | null;
  cabe: boolean | null;
}

export type EstadoCotizacion =
  'borrador' | 'enviada' | 'aceptada' | 'rechazada' | 'vencida' | 'facturada' | 'anulada';

export interface CotizacionListado {
  id: string;
  emisorId: string;
  numero: number;
  origen: 'propia' | 'externa';
  origenNombre: string | null;
  idExterno: string | null;
  /** Número del sistema de origen («C-3008»): se muestra en vez del correlativo. */
  numeroExterno: string | null;
  fechaEmision: string;
  vigenteHasta: string | null;
  receptorId: string;
  receptorSnapshot: ReceptorSnapshot;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
  /** Orden de compra del cliente (referencia 801 al facturar). */
  ocNumero: string | null;
  estado: EstadoCotizacion;
  estadoEn: string | null;
  enviadaEn: string | null;
  createdAt: string;
  updatedAt: string;
  documentos: number;
}

export interface CotizacionItem {
  id: string;
  nroLinea: number;
  productoId: string | null;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  cantidad: number;
  unidad: string | null;
  precioUnitario: number;
  descuentoPct: number | null;
  descuentoMonto: number | null;
  monto: number;
  exento: boolean;
  cantidadFacturada: number;
}

export interface Cotizacion extends Omit<CotizacionListado, 'documentos'> {
  formaPago: number | null;
  tasaIva: number;
  descuentoGlobalPct: number | null;
  descuentoGlobalMonto: number | null;
  condiciones: string | null;
  observaciones: string | null;
  ocFecha: string | null;
  estadoNota: string | null;
  items: CotizacionItem[];
  dtes?: Array<{
    id: string;
    tipoDte: number;
    folio: number | null;
    estado: EstadoDte;
    fechaEmision: string;
  }>;
}

// --- Órdenes de compra (ADR-026) ---

export type EstadoOrdenCompra =
  'borrador' | 'enviada' | 'confirmada' | 'recibida_parcial' | 'recibida' | 'cerrada' | 'anulada';

export interface ProveedorSnapshot {
  rut?: string;
  idExtranjero?: string;
  codigoPais: string;
  razonSocial: string;
  giro?: string;
  direccion?: string;
  comuna?: string;
  ciudad?: string;
  contacto?: string;
  correo?: string;
}

export interface OrdenCompraListado {
  id: string;
  emisorId: string;
  numero: number;
  fechaEmision: string;
  fechaEntrega: string | null;
  proveedorId: string;
  proveedorSnapshot: ProveedorSnapshot;
  moneda: string;
  tipoCambio: number | null;
  montoNeto: number;
  montoExento: number;
  tasaIva: number;
  iva: number;
  montoTotal: number;
  descuentoGlobalPct: number | null;
  descuentoGlobalMonto: number | null;
  estado: EstadoOrdenCompra;
  estadoEn: string | null;
  enviadaEn: string | null;
  createdAt: string;
  updatedAt: string;
  avanceRecepcion: number;
  facturas: number;
  importacionId: string | null;
}

export interface PaginaOrdenesCompra extends Pagina<OrdenCompraListado> {
  totales: Array<{
    moneda: string;
    cantidad: number;
    neto: number;
    exento: number;
    iva: number;
    total: number;
  }>;
}

export interface OrdenCompraItem {
  id: string;
  nroLinea: number;
  productoId: string | null;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  cantidad: number;
  unidad: string | null;
  precioUnitario: number;
  descuentoPct: number | null;
  descuentoMonto: number | null;
  monto: number;
  exento: boolean;
  cantidadRecibida: number;
}

export interface OrdenCompra extends Omit<OrdenCompraListado, 'avanceRecepcion' | 'facturas'> {
  lugarEntrega: string | null;
  incoterm: string | null;
  formaPago: number | null;
  condiciones: string | null;
  observaciones: string | null;
  estadoNota: string | null;
  items: OrdenCompraItem[];
}

export interface OrdenCompraDetalle extends OrdenCompra {
  recepciones: Array<{
    id: string;
    fecha: string;
    nota: string | null;
    createdAt: string;
    items: Array<{ nroLinea: number; cantidad: number }>;
  }>;
  recibidos: Array<{
    id: string;
    tipoDte: number;
    folio: number;
    fechaEmision: string;
    montoNeto: number;
    montoExento: number;
    iva: number;
    montoTotal: number;
    estado: 'pendiente' | 'aceptado' | 'reclamado';
  }>;
  avanceRecepcion: number;
  /** Neto más exento de las facturas vinculadas; null en moneda extranjera. */
  facturado: number | null;
}

// --- Registro de Compras y Ventas e IVA (ADR-024) ---

export type OperacionRcv = 'ventas' | 'compras';
export type EstadoRcv = 'REGISTRO' | 'PENDIENTE' | 'NO_INCLUIR' | 'RECLAMADO';
export type CuadraturaRcv = 'coincide' | 'monto_distinto' | 'solo_sii';

export interface TotalesTipoRcv {
  tipoDte: number;
  nombre?: string;
  documentos: number;
  montoExento: number;
  montoNeto: number;
  iva: number;
  ivaNoRecuperable: number;
  ivaUsoComun: number;
  ivaActivoFijo: number;
  montoTotal: number;
}

export interface ConteoCuadratura {
  coincide: number;
  monto_distinto: number;
  solo_sii: number;
}

export interface ConfigIva {
  diaPago: 12 | 20;
  ppmTasa: number | null;
  remanenteInicial: { periodo: string; monto: number } | null;
}

export interface F29Periodo {
  id: string;
  periodo: string;
  propuestaSii: {
    debito?: number | null;
    credito?: number | null;
    remanenteAnterior?: number | null;
    ivaDeterminado?: number | null;
    ppm?: number | null;
    total?: number | null;
  } | null;
  declarado: {
    total?: number | null;
    remanenteSiguiente?: number | null;
    fecha?: string | null;
  } | null;
  nota: string | null;
  updatedAt: string;
}

export interface RcvSeccionVista {
  id: string | null;
  operacion: OperacionRcv;
  estado: EstadoRcv;
  resumenSii: TotalesTipoRcv[] | null;
  resumenEn: string | null;
  detalleEn: string | null;
  archivoNombre: string | null;
  filas: number;
  filasConError: number;
  detalle: TotalesTipoRcv[];
  cuadratura: ConteoCuadratura;
}

export interface RcvPeriodo {
  periodo: string;
  secciones: RcvSeccionVista[];
  propios: { ventas: TotalesTipoRcv[]; compras: TotalesTipoRcv[] };
  soloPropio: {
    ventas: Array<{
      id: string;
      fuente: 'dte' | 'sin_xml';
      tipoDte: number;
      folio: number;
      fechaEmision: string;
      receptorRut: string;
      receptorRazonSocial: string;
      montoTotal: number;
      estado: string;
    }>;
    compras: Array<{
      id: string;
      rutEmisor: string;
      razonSocialEmisor: string;
      tipoDte: number;
      folio: number;
      fechaEmision: string;
      recibidoEn: string;
      montoTotal: number;
      estado: string;
    }>;
  };
  f29: F29Periodo | null;
  config: ConfigIva;
}

export interface RcvPeriodoResumen {
  periodo: string;
  secciones: Array<{
    operacion: OperacionRcv;
    estado: EstadoRcv;
    resumenEn: string | null;
    detalleEn: string | null;
    filas: number;
  }>;
  f29: { propuestaSii: boolean; declarado: boolean } | null;
}

export interface RcvDocumento {
  id: string;
  operacion: OperacionRcv;
  estado: EstadoRcv;
  tipoDte: number;
  folio: number;
  rutContraparte: string;
  razonSocial: string;
  fechaEmision: string;
  fechaRecepcionSii: string | null;
  fechaAcuse: string | null;
  fechaReclamo: string | null;
  tipoTransaccion: string | null;
  montoExento: number;
  montoNeto: number;
  iva: number;
  ivaNoRecuperable: number;
  codigoIvaNoRecuperable: string | null;
  ivaUsoComun: number;
  netoActivoFijo: number;
  ivaActivoFijo: number;
  ivaRetenido: number;
  otrosImpuestos: Array<{ codigo: string; valor: number; tasa: number | null }> | null;
  montoTotal: number;
  refTipo: number | null;
  refFolio: number | null;
  dteId: string | null;
  dteSinXmlId: string | null;
  dteRecibidoId: string | null;
  cuadratura: CuadraturaRcv;
  diferencias: Record<string, { sii: number; propio: number }> | null;
}

export interface ResultadoCargaRcv {
  simulado: boolean;
  archivos: Array<{
    nombre: string;
    periodo: string | null;
    operacion: OperacionRcv | null;
    estado: EstadoRcv | null;
    filas: number;
    repetidas: number;
    errores: Array<{ linea: number; motivo: string }>;
    cuadratura: ConteoCuadratura | null;
    filasAnteriores: number;
    avisos: string[];
  }>;
}

export interface LineaIva {
  tipoDte: number;
  documentos: number;
  signo: 1 | -1 | 0;
  monto: number;
}

export interface CalculoIva {
  periodo: string;
  fuentes: { ventas: string; compras: string };
  debito: { lineas: LineaIva[]; total: number };
  credito: {
    lineas: LineaIva[];
    total: number;
    ivaNoRecuperable: number;
    ivaUsoComun: number;
    ivaActivoFijo: number;
  };
  remanenteAnterior: {
    monto: number;
    origen: 'declarado' | 'estimado' | 'configuracion' | 'ninguno';
  };
  ivaDeterminado: number;
  ivaAPagar: number;
  remanenteSiguiente: number;
  ppm: { tasa: number; base: number; monto: number } | null;
  totalAPagar: number;
  diaPago: 12 | 20;
  fechaPago: string;
  porDecidir: { documentos: number; iva: number; enBandeja: number; ivaBandeja: number };
  texto: string;
  avisos: string[];
}

// --- Historial e inteligencia de negocios (ADR-022, fase 6) ---

export interface MontosVenta {
  documentos: number;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
}

export interface MesVenta extends MontosVenta {
  /** AAAA-MM. */
  mes: string;
  anterior: MontosVenta;
}

export interface RangoReporte {
  desde: string;
  hasta: string;
}

export interface PeriodoReporte {
  anio: number;
  actual: RangoReporte;
  anterior: RangoReporte;
}

export interface ClienteVentas extends MontosVenta {
  empresaId: string | null;
  rut: string;
  razonSocial: string;
  ultimaVez: string;
}

export interface ProductoVentas {
  productoId: string;
  codigo: string;
  nombre: string;
  documentos: number;
  cantidad: number;
  monto: number;
  ultimaVez: string;
}

export interface DocumentoVenta {
  fuente: 'dte' | 'sin_xml';
  id: string;
  tipoDte: number;
  folio: number | null;
  fechaEmision: string;
  fechaVencimiento: string | null;
  estado: string;
  montoTotal: number;
}

export interface PanelVentas extends PeriodoReporte {
  totales: { actual: MontosVenta; anterior: MontosVenta; clientes: number };
  meses: MesVenta[];
  clientes: ClienteVentas[];
  productos: ProductoVentas[];
  lineasSinProducto: number;
  estados: Partial<Record<EstadoDte, number>>;
  pendientesSii: number;
  recibidosPorVencer: {
    cantidad: number;
    montoTotal: number;
    proximos: Array<{
      id: string;
      tipoDte: number;
      folio: number;
      razonSocialEmisor: string;
      plazoReclamo: string;
      montoTotal: number;
    }>;
  };
}

export interface FichaCliente extends PeriodoReporte {
  empresa: { id: string; rut: string; razonSocial: string; giro: string | null };
  totales: { actual: MontosVenta; anterior: MontosVenta };
  resumen: MontosVenta & { primera: string | null; ultima: string | null };
  porAnio: Array<MontosVenta & { anio: number }>;
  meses: MesVenta[];
  productos: ProductoVentas[];
  recientes: DocumentoVenta[];
  porVencer: DocumentoVenta[];
}

export interface CantidadMonto {
  documentos: number;
  cantidad: number;
  monto: number;
}

export interface FichaProducto extends PeriodoReporte {
  producto: {
    id: string;
    codigo: string;
    nombre: string;
    unidad: string;
    precioNeto: number;
    exento: boolean;
    activo: boolean;
  };
  totales: { actual: CantidadMonto; anterior: CantidadMonto };
  resumen: CantidadMonto & { clientes: number; primera: string | null; ultima: string | null };
  porAnio: Array<CantidadMonto & { anio: number }>;
  meses: Array<
    CantidadMonto & { mes: string; precioPromedio: number | null; anterior: CantidadMonto }
  >;
  clientes: Array<
    CantidadMonto & {
      empresaId: string | null;
      rut: string;
      razonSocial: string;
      ultimaVez: string;
    }
  >;
  precios: Array<{ precioNeto: number; vigenteDesde: string }>;
}

// --- Inventario (ADR-026, etapa 2) ---

export interface SaldoInventario {
  id: string;
  codigo: string;
  nombre: string;
  unidad: string;
  activo: boolean;
  controlaStock: boolean;
  stock: number;
  costoPromedio: number;
  valor: number;
}

export interface ListadoInventario {
  data: Array<SaldoInventario & { ultimoMovimiento: string | null }>;
  totales: { productos: number; valor: number; negativos: number };
}

export type TipoMovimientoInventario =
  'stock_inicial' | 'entrada_compra' | 'salida_venta' | 'ajuste' | 'reverso' | 'ajuste_costo';

export interface MovimientoInventario {
  id: string;
  fecha: string;
  tipo: TipoMovimientoInventario;
  cantidad: number;
  costoUnitario: number;
  valor: number;
  stockResultante: number;
  costoResultante: number;
  nota: string | null;
  reversoDeId: string | null;
  importacionId: string | null;
  createdAt: string;
  documento: { id: string; tipoDte: number; folio: number | null } | null;
  ordenCompra: { id: string; numero: number } | null;
  reversado: boolean;
}

export interface PrecioCompra {
  proveedorId: string;
  proveedor: string;
  ordenCompraId: string;
  numero: number;
  fecha: string;
  moneda: string;
  precioUnitario: number;
  descuentoPct: number | null;
  cantidad: number;
}

export interface FichaInventario {
  producto: SaldoInventario;
  movimientos: { data: MovimientoInventario[]; next_cursor: string | null };
  preciosCompra: PrecioCompra[];
}

// --- Importaciones (ADR-026, etapa 3) ---

export type MetodoProrrateo = 'fob' | 'peso' | 'cantidad' | 'directo';

export interface Gasto {
  id: string;
  fecha: string;
  descripcion: string;
  proveedorId: string | null;
  proveedor: string | null;
  documento: string | null;
  categoria: string | null;
  moneda: string;
  montoMoneda: number;
  tipoCambio: number | null;
  monto: number;
  notas: string | null;
}

interface CamposImportacion {
  id: string;
  numero: number;
  nombre: string | null;
  moneda: string;
  tipoCambio: number | null;
  dinNumero: string | null;
  dinFecha: string | null;
  dinIva: number | null;
  notas: string | null;
  estado: 'abierta' | 'cerrada';
  cerradaEn: string | null;
  createdAt: string;
}

export interface ImportacionListado extends CamposImportacion {
  ordenes: Array<{ id: string; numero: number; proveedor: string }>;
  totalGastos: number;
}

export interface LineaCosteo {
  ordenCompraItemId: string;
  ordenCompraId: string;
  numeroOrden: number;
  productoId: string | null;
  codigo: string | null;
  nombre: string;
  cantidad: number;
  fob: number;
  gastos: number;
  total: number;
  costoUnitario: number;
  provisional: number | null;
  ajuste: number | null;
}

export interface ItemImportado {
  id: string;
  nroLinea: number;
  productoId: string | null;
  codigo: string | null;
  nombre: string;
  cantidad: number;
  cantidadRecibida: number;
  monto: number;
  pesoKg: number | null;
}

export interface GastoImportacion {
  id: string;
  origen: 'recibido' | 'gasto' | 'din';
  concepto: string;
  monto: number;
  metodo: MetodoProrrateo;
  ordenCompraItemId: string | null;
  recibido: {
    id: string;
    tipoDte: number;
    folio: number;
    razonSocialEmisor: string;
    fechaEmision: string;
  } | null;
  gasto: Gasto | null;
}

export interface Importacion extends CamposImportacion {
  ordenes: Array<{
    id: string;
    numero: number;
    estado: EstadoOrdenCompra;
    fechaEmision: string;
    moneda: string;
    tipoCambio: number | null;
    proveedor: string;
    montoTotal: number;
    items: ItemImportado[];
  }>;
  gastos: GastoImportacion[];
  registroDin: { periodo: string; fechaEmision: string; iva: number; montoTotal: number } | null;
  costeo: LineaCosteo[] | null;
  errorCosteo: { code: string; message: string } | null;
}

/** Autocompletado por RUT (ADR-027): GET /emisores/{id}/contribuyentes/{rut}. */
export interface DatosContribuyente {
  rut: string;
  /** Ya registrada con ese RUT. */
  empresaId: string | null;
  razonSocial: string | null;
  giro: string | null;
  actecos: number[];
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  correoIntercambio: string | null;
  fuentes: Array<{
    fuente: 'empresa' | 'recibido' | 'emitido' | 'sii' | 'agente' | 'externo';
    referencia: string;
    /** Páginas web de donde salió cada dato (búsqueda del agente). */
    enlaces?: Array<{ url: string; campos: string[] }>;
  }>;
  avisos: string[];
  externoDisponible: boolean;
  /** Por qué no hay búsqueda web: sin clave, apagada o con el límite alcanzado. */
  externoMotivo: string | null;
}

/** Inteligencia artificial (ADR-029): GET /ia, /ia/consumo, /ia/usos. */
export type ProveedorIa = 'anthropic' | 'openai' | 'google';

export interface ClaveIa {
  proveedor: ProveedorIa;
  nombre: string;
  consola: string;
  ejemplo: string;
  origen: 'base' | 'entorno' | null;
  prefijo: string | null;
  workspaceId: string | null;
  verificadaEn: string | null;
  ultimoUsoEn: string | null;
  createdAt: string | null;
}

export interface LimiteIa {
  funcion: string;
  activo: boolean;
  presupuestoMensualUsd: number | null;
  limiteDiarioUsd: number | null;
  maxUsosDia: number | null;
  avisoPorcentaje: number;
}

export interface FuncionIa {
  funcion: string;
  nombre: string;
  descripcion: string;
  proveedor: ProveedorIa;
  modelos: string[];
  costoTipicoUsd: number;
  disponible: boolean;
  motivo: string | null;
  gastoMesUsd: number;
  usosMes: number;
}

export interface PrecioModeloIa {
  nombre: string;
  entrada: number;
  salida: number;
  cacheLectura: number;
  cacheEscritura: number;
}

export interface EstadoIa {
  claves: ClaveIa[];
  limites: Record<string, LimiteIa>;
  funciones: FuncionIa[];
  mes: { mes: string; costoUsd: number; usos: number };
  avisos: string[];
  precios: { modelos: Record<string, PrecioModeloIa>; busquedaWebUsd: number };
}

export interface VerificacionIa {
  ok: boolean;
  mensaje: string;
  modelos: string[];
}

export interface UsoIa {
  id: string;
  emisorId: string | null;
  funcion: string;
  proveedor: ProveedorIa;
  modelo: string;
  referencia: string | null;
  tokensEntrada: number;
  tokensSalida: number;
  tokensCacheLectura: number;
  tokensCacheEscritura: number;
  busquedas: number;
  costoUsd: number;
  ms: number;
  resultado: 'ok' | 'sin_datos' | 'error';
  error: string | null;
  actorTipo: 'usuario' | 'api_key' | 'sistema';
  actorId: string | null;
  createdAt: string;
}

export interface TotalConsumoIa {
  usos: number;
  costoUsd: number;
  tokensEntrada: number;
  tokensSalida: number;
  busquedas: number;
}

export interface ConsumoIa {
  mes: string;
  total: TotalConsumoIa;
  porDia: Array<{ dia: string; costoUsd: number; usos: number }>;
  porFuncion: Array<{ funcion: string } & TotalConsumoIa>;
  porModelo: Array<{ modelo: string } & TotalConsumoIa>;
  porEmisor: Array<{ emisorId: string | null } & TotalConsumoIa>;
  porResultado: { ok: number; sin_datos: number; error: number };
}
