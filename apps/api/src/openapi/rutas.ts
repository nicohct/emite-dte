import { z } from 'zod';
import { esquemaApiKey } from '../auth/api-keys';
import { esquemaCambio, esquemaInicio } from '../auth/auth.controller';
import { esquemaRestablecer, esquemaSolicitudRecuperacion } from '../auth/recuperacion';
import { esquemaCorreoSalida, esquemaPruebaCorreo } from '../correo/correo-salida.service';
import { esquemaUsuario, esquemaUsuarioParcial } from '../auth/usuarios';
import { esquemaFiltroAuditoria } from '../auditoria/auditoria.module';
import { esquemaPaginacion } from '../comun/paginacion';
import {
  esquemaCorreoCotizacion,
  esquemaCotizacion,
  esquemaEdicionCotizacion,
  esquemaEstadoCotizacion,
  esquemaFacturar,
  esquemaFiltroCotizaciones,
} from '../cotizaciones/cotizaciones.schemas';
import {
  esquemaCorreoOrdenCompra,
  esquemaDesdeRecibido,
  esquemaEdicionOrdenCompra,
  esquemaEstadoOrdenCompra,
  esquemaFiltroOrdenesCompra,
  esquemaOrdenCompra,
  esquemaRecepcion,
  esquemaVincularRecibido,
} from '../ordenes-compra/ordenes-compra.schemas';
import {
  esquemaAplicarReglas,
  esquemaClasificar,
  esquemaConciliar,
  esquemaConectarFintoc,
  esquemaEmisorBancos,
  esquemaSincronizarFintoc,
  esquemaCuadratura,
  esquemaFiltroCartolas,
  esquemaFiltroMovimientos,
  esquemaFiltroSugerencias,
  esquemaImportarCartola,
  esquemaVistaPreviaCartola,
} from '../bancos/bancos.schemas';
import {
  esquemaAnulacionAsiento,
  esquemaAsientoManual,
  esquemaCierreAnual,
  esquemaConfigContable,
  esquemaCuentaProveedor,
  esquemaDj1847,
  esquemaCerrarPeriodo,
  esquemaCategoriaContable,
  esquemaContabilizar,
  esquemaCuentaContable,
  esquemaEdicionCuentaContable,
  esquemaEmisorContable,
  esquemaExportarInforme,
  esquemaFiltroAsientos,
  esquemaMayor,
  esquemaPeriodoContable,
} from '../contabilidad/contabilidad.schemas';
import {
  esquemaExportarContador,
  esquemaProyeccion,
  esquemaReal,
  esquemaResumen,
} from '../flujo/flujo.schemas';
import {
  esquemaEdicionGasto,
  esquemaFiltroGastos,
  esquemaGasto,
  esquemaImportacionGastos,
} from '../gastos/gastos.schemas';
import {
  esquemaAgregarOrden,
  esquemaEdicionImportacion,
  esquemaFiltroImportaciones,
  esquemaGastoImportacion,
  esquemaImportacion as esquemaCarpetaImportacion,
  esquemaPesos,
} from '../importaciones/importaciones.schemas';
import {
  esquemaFiltroInventario,
  esquemaImportacionStock,
  esquemaMovimiento,
  esquemaPreciosCompra,
} from '../inventario/inventario.schemas';
import { esquemaPlantillaConfig } from '../documentos/plantilla-config';
import {
  esquemaAsignacion,
  esquemaCrearPlantilla,
  esquemaEditarPlantilla,
  esquemaEstimacion,
} from '../documentos/plantillas.module';
import {
  esquemaCorreo,
  esquemaDescarte,
  esquemaDte,
  esquemaEdicion,
  esquemaFiltroDtes,
  esquemaGuiasPorFacturar,
} from '../dtes/dtes.schemas';
import {
  esquemaCaf,
  esquemaCertificado,
  esquemaEmisor,
  esquemaEmisorParcial,
  esquemaUnidadSii,
} from '../emisores/emisores.schemas';
import {
  esquemaEmpresa,
  esquemaEmpresaParcial,
  esquemaFiltroEmpresas,
  esquemaImportacion,
} from '../empresas/empresas.schemas';
import { esquemaAnulacion, esquemaContinuidadQuery } from '../folios/folios.schemas';
import {
  esquemaActivarVarios,
  esquemaFiltroProductos,
  esquemaFoto,
  esquemaFusion,
  esquemaProducto,
  esquemaProductoParcial,
} from '../productos/productos.schemas';
import { esquemaImportacionDte } from '../importacion/importacion.schemas';
import { esquemaPrimerAdministrador } from '../puesta-en-marcha/puesta-en-marcha.module';
import { esquemaConsultaReporte } from '../reportes/reportes.schemas';
import { esquemaFiltroSinXml, esquemaImportacionSinXml } from '../sin-xml/sin-xml.module';
import {
  esquemaFiltroRecibidos,
  esquemaRegistroRecibido,
  esquemaTramiteSii,
} from '../recepcion/recepcion.service';
import {
  esquemaCargaRcv,
  esquemaConfigIva,
  esquemaExportarRcv,
  esquemaF29,
  esquemaFiltroRcvDocumentos,
} from '../registro/registro.schemas';
import {
  esquemaConsultaEmisorSii,
  esquemaConsultaFoliosSii,
  esquemaTareaAnulacion,
  esquemaTareaCasillas,
  esquemaTareaRegistro,
  esquemaTareaRespaldo,
  esquemaTareaTimbraje,
  esquemaAutocompletar,
} from '../sii/sii.schemas';
import { esquemaCrearWebhook, esquemaEditarWebhook } from '../webhooks/webhooks.module';
import {
  esquemaClaveIa,
  esquemaConsultaConsumoIa,
  esquemaFiltroUsosIa,
  esquemaLimitesIa,
} from '../ia/ia.schemas';
import * as R from './respuestas';
import { esquemaRol, esquemaRolParcial } from '../auth/roles';
import { esquemaConsultaInicio } from '../inicio/inicio.module';
import {
  esquemaAnulacion as esquemaAnulacionPago,
  esquemaAntiguedad,
  esquemaConfigPagos,
  esquemaEnviarEstadoCuenta,
  esquemaEstadoCuenta,
  esquemaRecordatorios,
  esquemaCuenta,
  esquemaEdicionCuenta,
  esquemaEmisorQuery as esquemaEmisorPagos,
  esquemaFiltroDocumentos,
  esquemaFiltroPagos,
  esquemaMarcarPagadas,
  esquemaPago,
  esquemaVencimientoRecibido,
} from '../pagos/pagos.schemas';

export type Etiqueta =
  | 'Autenticación'
  | 'Usuarios'
  | 'Auditoría'
  | 'API keys'
  | 'Emisores'
  | 'Folios'
  | 'Clientes y proveedores'
  | 'Productos'
  | 'Documentos'
  | 'Cotizaciones'
  | 'Órdenes de compra'
  | 'Inventario'
  | 'Importaciones'
  | 'Representación impresa'
  | 'Envíos al SII'
  | 'Webhooks'
  | 'Portal del SII'
  | 'Recibidos'
  | 'Registro de compras y ventas'
  | 'Cobros y pagos'
  | 'Bancos y conciliación'
  | 'Contabilidad'
  | 'Reportes'
  | 'Puesta en marcha'
  | 'Inteligencia artificial'
  | 'Correo de salida'
  | 'Operación';

export interface DefRuta {
  etiqueta: Etiqueta;
  resumen: string;
  descripcion?: string;
  query?: z.AnyZodObject;
  cuerpo?: z.ZodTypeAny;
  /** JSON, un archivo (`pdf`, `xml`, `html`, `csv`, `imagen`) o `vacia` (204). */
  respuesta: z.ZodTypeAny | 'pdf' | 'xml' | 'html' | 'csv' | 'imagen' | 'vacia';
  /** Exige `Idempotency-Key`. */
  idempotente?: boolean;
  /** Errores propios de la ruta, además de los comunes (400, 401, 403, 404). */
  errores?: Record<number, string>;
}

const conEmisor = (o: z.AnyZodObject) =>
  o.extend({
    emisorId: z
      .string()
      .uuid()
      .optional()
      .openapi({ description: 'Obligatorio con sesión; con API key se toma el de la clave' }),
  });
const emisorEnQuery = z.object({
  emisorId: z.string().uuid().optional().openapi({
    description: 'Obligatorio con sesión; con API key se toma el de la clave',
  }),
});
const copia = z.object({
  copia: z.enum(['cedible', 'ambas']).optional().openapi({
    description:
      'cedible: copia cedible con acuse de recibo; ambas: original y copia cedible en un solo PDF',
  }),
});
const documentoEnQuery = z
  .enum(['cotizacion', 'orden_compra', '33', '34', '52', '56', '61'])
  .optional()
  .openapi({
    description:
      'Con qué documento se muestra: `cotizacion` u `orden_compra` (sin recuadro ni timbre) o un tipo de DTE. Sin él, el último documento del emisor.',
  });
const configEnQuery = z.object({
  config: z
    .string()
    .optional()
    .openapi({ description: 'PlantillaConfig en JSON, para probar sin guardar' }),
  documento: documentoEnQuery,
});

/**
 * Una entrada por ruta del inventario, con la clave «MÉTODO /ruta» de Nest. El método, la ruta,
 * el permiso y el código de éxito salen del código; aquí va lo que no se puede deducir: textos,
 * esquemas de entrada y de salida. Una ruta sin entrada (o una entrada sin ruta) hace fallar la
 * prueba de `openapi.test.ts`.
 */
export const RUTAS: Record<string, DefRuta> = {
  // --- Autenticación ---
  'POST /auth/iniciar-sesion': {
    etiqueta: 'Autenticación',
    resumen: 'Iniciar sesión (UI)',
    descripcion:
      'Deja la cookie `emite_sesion` (HttpOnly, SameSite=Lax). Tras 5 contraseñas erradas la cuenta se bloquea 15 minutos; una IP con 20 fallos en 15 minutos espera (429).',
    cuerpo: esquemaInicio,
    respuesta: R.Sesion,
    errores: { 429: 'DEMASIADOS_INTENTOS' },
  },
  'POST /auth/cerrar-sesion': {
    etiqueta: 'Autenticación',
    resumen: 'Cerrar sesión',
    respuesta: 'vacia',
  },
  'GET /auth/yo': {
    etiqueta: 'Autenticación',
    resumen: 'Quién llama y qué alcances tiene',
    respuesta: R.Yo,
  },
  'POST /auth/cambiar-clave': {
    etiqueta: 'Autenticación',
    resumen: 'Cambiar la contraseña propia',
    descripcion: 'Mínimo 12 caracteres. Cierra las demás sesiones del usuario.',
    cuerpo: esquemaCambio,
    respuesta: R.Yo,
  },
  'GET /auth/recuperar-clave': {
    etiqueta: 'Autenticación',
    resumen: '¿Se puede recuperar la contraseña por correo?',
    descripcion:
      'Verdadero si hay correo de salida (app o .env) y PUBLIC_URL para armar el enlace.',
    respuesta: R.RecuperacionDisponible,
  },
  'POST /auth/recuperar-clave': {
    etiqueta: 'Autenticación',
    resumen: 'Pedir un enlace para elegir una contraseña nueva',
    descripcion:
      'Responde siempre lo mismo, exista o no la cuenta. Si es un usuario activo, le llega un enlace de un solo uso que vale 30 minutos (a lo más 3 por hora). Una IP con 5 solicitudes en 15 minutos espera (429).',
    cuerpo: esquemaSolicitudRecuperacion,
    respuesta: R.SolicitudRecuperacion,
    errores: { 429: 'DEMASIADOS_INTENTOS' },
  },
  'POST /auth/restablecer-clave': {
    etiqueta: 'Autenticación',
    resumen: 'Elegir una contraseña nueva con el enlace del correo',
    descripcion:
      'El token es el del fragmento `#token=…` del enlace. Desbloquea la cuenta y cierra todas sus sesiones.',
    cuerpo: esquemaRestablecer,
    respuesta: R.Ok,
    errores: { 400: 'ENLACE_INVALIDO o CLAVE_DEBIL', 429: 'DEMASIADOS_INTENTOS' },
  },

  // --- Usuarios ---
  'GET /usuarios': {
    etiqueta: 'Usuarios',
    resumen: 'Listar usuarios',
    respuesta: z.array(R.Usuario),
  },
  'POST /usuarios': {
    etiqueta: 'Usuarios',
    resumen: 'Crear usuario con contraseña temporal',
    cuerpo: esquemaUsuario,
    respuesta: R.UsuarioCreado,
    errores: { 409: 'USUARIO_DUPLICADO' },
  },
  'PATCH /usuarios/:id': {
    etiqueta: 'Usuarios',
    resumen: 'Editar nombre, rol, empresas o estado',
    descripcion: 'Desactivar cierra sus sesiones. Siempre debe quedar un admin activo.',
    cuerpo: esquemaUsuarioParcial,
    respuesta: R.Usuario,
  },
  'GET /roles': {
    etiqueta: 'Usuarios',
    resumen: 'Listar los roles de la matriz de permisos (ADR-033)',
    respuesta: z.array(R.Rol),
  },
  'POST /roles': {
    etiqueta: 'Usuarios',
    resumen: 'Crear un rol propio',
    cuerpo: esquemaRol,
    respuesta: R.Rol,
    errores: { 409: 'ROL_DUPLICADO' },
  },
  'PATCH /roles/:id': {
    etiqueta: 'Usuarios',
    resumen: 'Editar un rol propio (los base no se editan)',
    cuerpo: esquemaRolParcial,
    respuesta: R.Rol,
    errores: { 400: 'ROL_BASE', 409: 'ROL_DUPLICADO' },
  },
  'DELETE /roles/:id': {
    etiqueta: 'Usuarios',
    resumen: 'Borrar un rol propio sin usuarios',
    respuesta: 'vacia',
    errores: { 400: 'ROL_BASE', 409: 'ROL_EN_USO' },
  },
  'POST /usuarios/:id/restablecer-clave': {
    etiqueta: 'Usuarios',
    resumen: 'Restablecer la contraseña (temporal) y desbloquear',
    respuesta: R.ClaveTemporal,
  },

  // --- API keys ---
  'GET /emisores/:emisorId/api-keys': {
    etiqueta: 'API keys',
    resumen: 'Listar las API keys de un emisor',
    respuesta: z.array(R.ApiKey),
  },
  'POST /emisores/:emisorId/api-keys': {
    etiqueta: 'API keys',
    resumen: 'Crear una API key',
    descripcion: 'La clave `edte_…` se muestra sólo en esta respuesta; se guarda su SHA-256.',
    cuerpo: esquemaApiKey,
    respuesta: R.ApiKeyCreada,
  },
  'POST /api-keys/:id/revocar': {
    etiqueta: 'API keys',
    resumen: 'Revocar (definitivo)',
    respuesta: R.ApiKey,
    errores: { 409: 'YA_REVOCADA' },
  },

  // --- Inteligencia artificial (ADR-029) ---
  'GET /ia': {
    etiqueta: 'Inteligencia artificial',
    resumen: 'Estado de la IA: claves, límites, funciones y gasto del mes',
    descripcion:
      'Las claves se muestran sólo por su prefijo. Cada función dice si puede correr y, si no, por qué (sin clave, apagada, presupuesto mensual, límite diario o usos por día).',
    respuesta: R.EstadoIa,
  },
  'GET /ia/consumo': {
    etiqueta: 'Inteligencia artificial',
    resumen: 'Consumo de un mes por día, función, modelo y emisor',
    descripcion:
      'Costo estimado en dólares con la tabla de precios vigente al momento de cada uso. Sin `mes`, el mes en curso.',
    query: esquemaConsultaConsumoIa,
    respuesta: R.ConsumoIa,
  },
  'GET /ia/usos': {
    etiqueta: 'Inteligencia artificial',
    resumen: 'Cada llamada a un modelo, de la más reciente a la más antigua',
    query: esquemaFiltroUsosIa.merge(esquemaPaginacion),
    respuesta: R.pagina(R.UsoIa, 'PaginaUsosIa'),
  },
  'PUT /ia/limites': {
    etiqueta: 'Inteligencia artificial',
    resumen: 'Guardar los límites de gasto',
    descripcion:
      'Un objeto por ámbito: `*` para toda la instalación y el nombre de cada función. Apagar (`activo: false`) detiene la función aunque haya clave. Los topes en dólares son del mes calendario y del día en Chile.',
    cuerpo: esquemaLimitesIa,
    respuesta: R.LimitesIa,
  },
  'PUT /ia/claves/:proveedor': {
    etiqueta: 'Inteligencia artificial',
    resumen: 'Guardar o reemplazar la clave de un proveedor',
    descripcion:
      'Se cifra con `MASTER_KEY` y no se vuelve a mostrar; la anterior del mismo proveedor queda revocada. Con `verificar` (por omisión), se prueba antes listando los modelos del proveedor y una clave rechazada no se guarda.',
    cuerpo: esquemaClaveIa,
    respuesta: R.ClaveIaGuardada,
    errores: { 409: 'CLAVE_IA_FORMATO, CLAVE_IA_RECHAZADA' },
  },
  'DELETE /ia/claves/:proveedor': {
    etiqueta: 'Inteligencia artificial',
    resumen: 'Quitar la clave guardada',
    descripcion: 'Si el `.env` trae una (`ANTHROPIC_API_KEY`), esa vuelve a regir.',
    respuesta: 'vacia',
  },
  'POST /ia/claves/:proveedor/verificar': {
    etiqueta: 'Inteligencia artificial',
    resumen: 'Probar la clave vigente con el proveedor',
    descripcion: 'Lista los modelos del proveedor; no gasta tokens.',
    respuesta: R.VerificacionIa,
  },

  // --- Correo de salida ---
  'GET /correo-salida': {
    etiqueta: 'Correo de salida',
    resumen: 'Correo de salida vigente: el de la app, el del .env o ninguno',
    descripcion:
      'Sólo un Administrador que ve todas las empresas. La contraseña nunca se devuelve (`tieneClave`).',
    respuesta: R.EstadoCorreoSalida,
  },
  'PUT /correo-salida': {
    etiqueta: 'Correo de salida',
    resumen: 'Guardar el servidor SMTP de la instalación',
    descripcion:
      'Sin `clave` se mantiene la guardada; `""` la borra. Se guarda cifrada con MASTER_KEY. Mientras esté activo, reemplaza a SMTP_* del .env.',
    cuerpo: esquemaCorreoSalida,
    respuesta: R.EstadoCorreoSalida,
    errores: { 400: 'SIN_MASTER_KEY' },
  },
  'DELETE /correo-salida': {
    etiqueta: 'Correo de salida',
    resumen: 'Quitar la configuración de la app y volver al .env',
    respuesta: R.EstadoCorreoSalida,
  },
  'POST /correo-salida/prueba': {
    etiqueta: 'Correo de salida',
    resumen: 'Enviar un correo de prueba con el correo de salida vigente',
    descripcion:
      'Sin `para`, al correo de quien prueba. Si falla, `error` trae el motivo del servidor.',
    cuerpo: esquemaPruebaCorreo,
    respuesta: R.PruebaCorreo,
  },

  // --- Operación ---
  'GET /salud': { etiqueta: 'Operación', resumen: 'Estado del servicio', respuesta: R.Salud },

  // --- Puesta en marcha ---
  'GET /puesta-en-marcha': {
    etiqueta: 'Puesta en marcha',
    resumen: 'Si la instalación todavía no tiene usuarios',
    respuesta: R.EstadoPuestaEnMarcha,
  },
  'POST /puesta-en-marcha/administrador': {
    etiqueta: 'Puesta en marcha',
    resumen: 'Crear el primer administrador con el código del log',
    descripcion:
      'Sólo mientras no exista ningún usuario. `codigo` es el de un solo uso que la API escribe en su log al arrancar sin usuarios (`origen: puesta-en-marcha`); un reinicio escribe otro. La contraseña la elige la persona (mínimo 12 caracteres). Deja la cookie `emite_sesion`, como el inicio de sesión. 10 códigos errados por IP en 15 minutos esperan (429).',
    cuerpo: esquemaPrimerAdministrador,
    respuesta: R.Sesion,
    errores: {
      403: 'CODIGO_INVALIDO, ORIGEN_INVALIDO',
      409: 'YA_CONFIGURADA',
      429: 'DEMASIADOS_INTENTOS',
    },
  },
  'GET /puesta-en-marcha/pasos': {
    etiqueta: 'Puesta en marcha',
    resumen: 'Qué falta configurar en cada emisor',
    descripcion:
      'Certificado activo, tipos con CAF activo del ambiente del emisor y si la plantilla del PDF se guardó alguna vez. Lo usa el asistente de la web.',
    respuesta: R.PasosPuestaEnMarcha,
  },

  // --- Emisores ---
  'GET /emisores': {
    etiqueta: 'Emisores',
    resumen: 'Listar emisores',
    descripcion: 'Con una API key, sólo el de la clave.',
    respuesta: z.array(R.Emisor),
  },
  'GET /emisores/unidad-sii': {
    etiqueta: 'Emisores',
    resumen: 'Unidad del SII de una comuna',
    descripcion:
      'Sugerencia para el recuadro rojo («S.I.I. - <unidad>») según la tabla de oficinas del SII; `unidad` es null si la comuna no está. Depende del domicilio: confírmela en sii.cl. Cada documento guarda la unidad vigente al emitirlo.',
    query: esquemaUnidadSii,
    respuesta: R.UnidadSii,
  },
  'GET /emisores/:id': { etiqueta: 'Emisores', resumen: 'Obtener un emisor', respuesta: R.Emisor },
  'POST /emisores': {
    etiqueta: 'Emisores',
    resumen: 'Crear emisor',
    cuerpo: esquemaEmisor,
    respuesta: R.Emisor,
  },
  'PATCH /emisores/:id': {
    etiqueta: 'Emisores',
    resumen: 'Editar emisor',
    descripcion:
      'Datos que se escriben en los documentos nuevos (los emitidos no cambian). Lo omitido no cambia; `null` borra un dato opcional. El RUT no se edita. Queda en la auditoría.',
    cuerpo: esquemaEmisorParcial,
    respuesta: R.Emisor,
  },
  'POST /emisores/:id/certificados': {
    etiqueta: 'Emisores',
    resumen: 'Cargar certificado digital (PFX en base64)',
    descripcion: 'Se guarda cifrado con MASTER_KEY y pasa a ser el activo.',
    cuerpo: esquemaCertificado,
    respuesta: R.Certificado,
  },
  'GET /emisores/:id/certificados': {
    etiqueta: 'Emisores',
    resumen: 'Certificados del emisor',
    respuesta: z.array(R.Certificado),
  },
  'GET /plantillas/bases': {
    etiqueta: 'Representación impresa',
    resumen: 'Configuración de fábrica de las bases (clásica, compacta, destacada)',
    respuesta: z.record(R.PlantillaConfig),
  },
  'GET /emisores/:emisorId/plantillas': {
    etiqueta: 'Representación impresa',
    resumen: 'Plantillas del emisor, la predeterminada y la de cada tipo de documento',
    descripcion:
      'Un emisor sin plantillas recibe «Mi plantilla» (clásica) en la primera consulta. `capacidad` dice cuántas líneas de detalle caben en una hoja: el SII exige que el documento quepa en una.',
    respuesta: R.PlantillasEmisor,
  },
  'POST /emisores/:emisorId/plantillas': {
    etiqueta: 'Representación impresa',
    resumen: 'Crear una plantilla desde una base, una copia o una configuración',
    descripcion:
      'Mide la capacidad con Gotenberg (unos segundos). La primera plantilla de un emisor queda como predeterminada.',
    cuerpo: esquemaCrearPlantilla,
    respuesta: R.Plantilla,
    errores: { 409: 'NOMBRE_REPETIDO' },
  },
  'POST /emisores/:emisorId/plantillas/estimacion': {
    etiqueta: 'Representación impresa',
    resumen: 'Cuántas líneas ocupa un documento y cuántas caben en la plantilla de su tipo',
    descripcion:
      'La misma cuenta que rechaza la emisión con `NO_CABE_EN_HOJA`, para mostrarla mientras se escribe. No guarda nada.',
    cuerpo: esquemaEstimacion,
    respuesta: R.Estimacion,
  },
  'PUT /emisores/:emisorId/plantillas/asignacion': {
    etiqueta: 'Representación impresa',
    resumen: 'Elegir la plantilla predeterminada y la de cada tipo de documento',
    cuerpo: esquemaAsignacion,
    respuesta: R.PlantillasEmisor,
    errores: { 400: 'PLANTILLA_INVALIDA' },
  },
  'GET /plantillas/:id': {
    etiqueta: 'Representación impresa',
    resumen: 'Una plantilla',
    respuesta: R.Plantilla,
  },
  'PATCH /plantillas/:id': {
    etiqueta: 'Representación impresa',
    resumen: 'Renombrar o cambiar la configuración',
    descripcion:
      'Con `config` vuelve a medir la capacidad. Los PDF ya generados se rehacen con la plantilla nueva al abrirlos.',
    cuerpo: esquemaEditarPlantilla,
    respuesta: R.Plantilla,
    errores: { 409: 'NOMBRE_REPETIDO' },
  },
  'DELETE /plantillas/:id': {
    etiqueta: 'Representación impresa',
    resumen: 'Eliminar una plantilla',
    descripcion: 'No la predeterminada. Los tipos que la usaban pasan a la predeterminada.',
    respuesta: 'vacia',
    errores: { 409: 'PLANTILLA_PREDETERMINADA' },
  },
  'POST /plantillas/:id/medir': {
    etiqueta: 'Representación impresa',
    resumen: 'Volver a medir cuántas líneas caben',
    respuesta: R.Plantilla,
    errores: { 400: 'SIN_GOTENBERG' },
  },
  'GET /emisores/:emisorId/plantilla': {
    etiqueta: 'Representación impresa',
    resumen: 'Configuración de la plantilla predeterminada del PDF',
    respuesta: R.PlantillaConfig,
  },
  'PATCH /emisores/:emisorId/plantilla': {
    etiqueta: 'Representación impresa',
    resumen: 'Guardar la configuración de la plantilla',
    cuerpo: esquemaPlantillaConfig,
    respuesta: R.PlantillaConfig,
  },
  'GET /emisores/:emisorId/plantilla/vista-previa': {
    etiqueta: 'Representación impresa',
    resumen: 'Vista previa HTML de la plantilla',
    query: configEnQuery,
    respuesta: 'html',
  },
  'POST /emisores/:emisorId/plantilla/vista-previa': {
    etiqueta: 'Representación impresa',
    resumen: 'Vista previa HTML con la configuración en el cuerpo',
    query: z.object({ documento: documentoEnQuery }),
    cuerpo: esquemaPlantillaConfig,
    respuesta: 'html',
  },
  'GET /emisores/:emisorId/plantilla/vista-previa.pdf': {
    etiqueta: 'Representación impresa',
    resumen: 'Vista previa en PDF',
    query: configEnQuery,
    respuesta: 'pdf',
  },
  'POST /emisores/:emisorId/plantilla/vista-previa.pdf': {
    etiqueta: 'Representación impresa',
    resumen: 'Vista previa en PDF con la configuración en el cuerpo',
    query: z.object({ documento: documentoEnQuery }),
    cuerpo: esquemaPlantillaConfig,
    respuesta: 'pdf',
  },

  // --- Folios ---
  'POST /emisores/:emisorId/caf': {
    etiqueta: 'Folios',
    resumen: 'Cargar un CAF',
    descripcion:
      'Se valida contra el emisor y su ambiente y se guarda cifrado. `folioInicial` salta folios ya usados en otro sistema.',
    cuerpo: esquemaCaf,
    respuesta: R.Caf,
    errores: { 409: 'CAF_DUPLICADO' },
  },
  'GET /emisores/:emisorId/folios': {
    etiqueta: 'Folios',
    resumen: 'Folios disponibles por tipo y CAF',
    respuesta: z.array(R.ResumenFolios),
  },
  'GET /emisores/:emisorId/folios/continuidad': {
    etiqueta: 'Folios',
    resumen: 'Folios faltantes por tipo',
    descripcion:
      'Cuenta los documentos con y sin XML; cada hueco trae el documento anterior y el siguiente (su fecha ubica el mes) y si está anulado en el SII. `asignado_sin_documento`: la emisión tomó el folio pero el documento no existe.',
    query: esquemaContinuidadQuery,
    respuesta: z.array(R.ContinuidadFolios),
  },
  'POST /emisores/:emisorId/folios/anulados': {
    etiqueta: 'Folios',
    resumen: 'Registrar folios anulados en el SII',
    descripcion:
      'Registro local de lo anulado en sii.cl; no anula nada en el SII. La emisión salta esos folios. Sólo admin.',
    cuerpo: esquemaAnulacion,
    respuesta: R.AnulacionRegistrada,
    errores: { 409: 'FOLIO_USADO, FOLIO_YA_ANULADO' },
  },
  'DELETE /emisores/:emisorId/folios/anulados/:loteId': {
    etiqueta: 'Folios',
    resumen: 'Quitar un registro de anulación',
    descripcion: 'Para corregir un rango mal registrado. No toca el SII. Sólo admin.',
    respuesta: 'vacia',
  },

  // --- Clientes y proveedores ---
  'GET /empresas/exportar': {
    etiqueta: 'Clientes y proveedores',
    resumen: 'Exportar a CSV',
    descripcion:
      'Los mismos filtros del listado (`q`, `es_cliente`, `es_proveedor`, `activo`), con las columnas que acepta `POST /empresas/importar`: dirección y contacto principales, correos DTE activos separados por coma.',
    query: conEmisor(esquemaFiltroEmpresas),
    respuesta: 'csv',
  },
  'GET /empresas': {
    etiqueta: 'Clientes y proveedores',
    resumen: 'Listar y buscar',
    query: conEmisor(esquemaFiltroEmpresas.merge(esquemaPaginacion)),
    respuesta: R.pagina(R.Empresa, 'PaginaEmpresas'),
  },
  'GET /empresas/por-rut/:rut': {
    etiqueta: 'Clientes y proveedores',
    resumen: 'Buscar por RUT',
    query: emisorEnQuery,
    respuesta: R.Empresa,
  },
  'POST /empresas/importar': {
    etiqueta: 'Clientes y proveedores',
    resumen: 'Importar CSV',
    descripcion:
      'CSV en base64 (UTF-8 o Windows-1252; separador `;`, `,` o tabulación). `simular: true` valida y cuenta sin escribir. Columnas en docs/05.',
    cuerpo: conEmisor(esquemaImportacion),
    respuesta: R.ResultadoImportacion,
  },
  'GET /empresas/:id': {
    etiqueta: 'Clientes y proveedores',
    resumen: 'Detalle',
    respuesta: R.Empresa,
  },
  'POST /empresas': {
    etiqueta: 'Clientes y proveedores',
    resumen: 'Crear',
    cuerpo: conEmisor(esquemaEmpresa),
    respuesta: R.Empresa,
    errores: { 409: 'EMPRESA_DUPLICADA' },
  },
  'PATCH /empresas/:id': {
    etiqueta: 'Clientes y proveedores',
    resumen: 'Editar',
    descripcion:
      'Sólo cambia lo que viene. `direcciones` y `contactos`, si vienen, reemplazan la lista: con `id` se actualizan, sin `id` se crean y los ausentes se eliminan.',
    cuerpo: esquemaEmpresaParcial,
    respuesta: R.Empresa,
  },

  // --- Productos ---
  'GET /productos': {
    etiqueta: 'Productos',
    resumen: 'Listar y buscar',
    query: conEmisor(esquemaFiltroProductos.merge(esquemaPaginacion)),
    respuesta: R.pagina(R.Producto, 'PaginaProductos'),
  },
  'GET /productos/exportar': {
    etiqueta: 'Productos',
    resumen: 'Exportar el catálogo a CSV con el uso de cada producto',
    descripcion:
      'Todos los productos (activos e inactivos) con documentos, cantidad, última vez y clientes, y las columnas vacías `fusionar_en` y `codigo_nuevo` para depurarlo en una planilla y volver a importarlo.',
    query: emisorEnQuery,
    respuesta: 'csv',
  },
  'GET /productos/duplicados': {
    etiqueta: 'Productos',
    resumen: 'Posibles duplicados',
    descripcion:
      'Grupos de productos activos con el mismo nombre o el mismo código una vez normalizados (mayúsculas, sin tildes ni signos), con el más usado primero.',
    query: emisorEnQuery,
    respuesta: z.array(R.GrupoDuplicados),
  },
  'GET /productos/categorias': {
    etiqueta: 'Productos',
    resumen: 'Categorías en uso',
    descripcion:
      'Cada categoría con cuántos productos (no fusionados) la usan, la más usada primero. Al crear o editar, una categoría que coincide con una existente sin mayúsculas, tildes ni signos se guarda con la grafía existente.',
    query: emisorEnQuery,
    respuesta: z.array(R.CategoriaProductos),
  },
  'GET /productos/por-codigo/:codigo': {
    etiqueta: 'Productos',
    resumen: 'Buscar por código',
    descripcion:
      'También por un código o nombre antiguo (alias). Un producto fusionado responde con el que lo absorbió.',
    query: emisorEnQuery,
    respuesta: R.Producto,
  },
  'POST /productos/importar': {
    etiqueta: 'Productos',
    resumen: 'Importar CSV',
    descripcion:
      '`precio_neto` o `precio_bruto` (con IVA). `codigo_nuevo` recodifica (el código viejo queda como alias) y `fusionar_en` absorbe la fila en el producto con ese código, al final del archivo. Columnas en docs/05.',
    cuerpo: conEmisor(esquemaImportacion),
    respuesta: R.ResultadoImportacion,
  },
  'POST /productos/fusionar': {
    etiqueta: 'Productos',
    resumen: 'Fusionar productos en uno',
    descripcion:
      'Las líneas de los documentos pasan a apuntar al destino; los absorbidos quedan inactivos con `fusionadoEnId` y su código y nombre quedan como alias del destino. Los precios históricos se conservan. Un origen que lleva inventario (`controlaStock` o `movimientosInventario` del detalle mayor que cero) se rechaza con `PRODUCTO_CON_INVENTARIO`.',
    cuerpo: conEmisor(esquemaFusion),
    respuesta: R.ResultadoFusion,
    errores: { 409: 'PRODUCTO_YA_FUSIONADO, PRODUCTO_CON_INVENTARIO' },
  },
  'POST /productos/activar-varios': {
    etiqueta: 'Productos',
    resumen: 'Activar o desactivar varios',
    descripcion: 'Un producto absorbido por una fusión no se reactiva.',
    cuerpo: conEmisor(esquemaActivarVarios),
    respuesta: z.object({ cambiados: z.number().int() }).openapi('Cambiados'),
  },
  'GET /productos/:id': {
    etiqueta: 'Productos',
    resumen: 'Detalle con historial de precios',
    descripcion:
      'Trae además `movimientosInventario`, para saber antes de fusionar si el producto lleva inventario.',
    respuesta: R.ProductoDetalle,
  },
  'POST /productos': {
    etiqueta: 'Productos',
    resumen: 'Crear',
    cuerpo: conEmisor(esquemaProducto),
    respuesta: R.Producto,
    errores: { 409: 'PRODUCTO_DUPLICADO' },
  },
  'GET /productos/:id/foto': {
    etiqueta: 'Productos',
    resumen: 'Foto del producto',
    descripcion: 'La imagen tal como se subió (JPEG, PNG o WebP). 404 si no tiene.',
    respuesta: 'imagen',
  },
  'PUT /productos/:id/foto': {
    etiqueta: 'Productos',
    resumen: 'Subir o reemplazar la foto',
    descripcion:
      'JPEG, PNG o WebP de hasta 2 MB en base64 (se acepta con o sin prefijo `data:`). El formato se reconoce por el contenido. Se guarda en disco junto a los PDF.',
    cuerpo: esquemaFoto,
    respuesta: z.object({ tieneFoto: z.literal(true) }).openapi('FotoGuardada'),
    errores: { 400: 'FOTO_GRANDE, FOTO_FORMATO' },
  },
  'DELETE /productos/:id/foto': {
    etiqueta: 'Productos',
    resumen: 'Quitar la foto',
    respuesta: z.object({ tieneFoto: z.literal(false) }).openapi('FotoQuitada'),
  },
  'PATCH /productos/:id': {
    etiqueta: 'Productos',
    resumen: 'Editar',
    descripcion:
      'Un precio nuevo queda en el historial. `categoria: null` quita la categoría y `impuestoAdicionalCodigo: null` el impuesto adicional; lo mismo `marca`, `codigoBarras`, `stockMinimo` y `proveedorPreferidoId`. `origen: "manual"` (el único valor admitido) adopta como catálogo vigente un producto que vino del historial o de un CSV.',
    cuerpo: esquemaProductoParcial,
    respuesta: R.Producto,
  },

  // --- Documentos ---
  'GET /dtes': {
    etiqueta: 'Documentos',
    resumen: 'Listar con filtros',
    descripcion:
      'Por omisión, fecha de emisión más reciente primero (`orden` y `direccion` cambian la columna). `estado` acepta varios separados por coma; sin él no aparecen los borradores descartados. `q`: RUT o parte de la razón social; `producto`: código o nombre en las líneas; `periodo`: mes AAAA-MM; `correo=si|no`; `ref_tipo` y `ref_folio`: referencias.',
    query: esquemaFiltroDtes.merge(esquemaPaginacion),
    respuesta: R.pagina(R.DteListado, 'PaginaDtes'),
  },
  'GET /dtes/guias-por-facturar': {
    etiqueta: 'Documentos',
    resumen: 'Guías de un cliente sin factura',
    descripcion:
      'Guías de despacho emitidas al cliente (indicador de traslado 1, 2 o 3) que ninguna factura del mismo ambiente cita todavía; una factura en borrador también cuenta. Las más antiguas primero, hasta 200.',
    query: esquemaGuiasPorFacturar,
    respuesta: z.array(R.DteListado),
  },
  'GET /dtes/resumen': {
    etiqueta: 'Documentos',
    resumen: 'Totales de lo filtrado',
    descripcion:
      'Los mismos parámetros que el listado. Las notas de crédito restan y las de débito suman.',
    query: esquemaFiltroDtes,
    respuesta: R.ResumenDtes,
  },
  'GET /dtes/exportar': {
    etiqueta: 'Documentos',
    resumen: 'CSV de lo filtrado',
    descripcion: 'Los mismos parámetros y el mismo orden que el listado; hasta 20.000 filas.',
    query: esquemaFiltroDtes,
    respuesta: 'csv',
  },
  'POST /dtes': {
    etiqueta: 'Documentos',
    resumen: 'Crear un borrador, o crear y emitir',
    descripcion: [
      'Con `"emitir": true` asigna folio, timbra y firma en la misma llamada; el envío al SII y el PDF quedan en cola.',
      'El receptor va por `rut` (catálogo) o completo (crea o actualiza la empresa). Las líneas con `productoCodigo` o `productoId` toman del catálogo lo que no traigan.',
      'Exige `Idempotency-Key`: un reintento con la misma clave devuelve el mismo documento; si la emisión falló tras crear el borrador, lo retoma.',
    ].join('\n\n'),
    cuerpo: conEmisor(esquemaDte),
    respuesta: R.Dte,
    idempotente: true,
    errores: { 409: 'SIN_FOLIOS, CAF_VENCIDO, DTE_INMUTABLE, EMISOR_SIN_RESOLUCION' },
  },
  // --- Cotizaciones ---
  'GET /cotizaciones/exportar': {
    etiqueta: 'Cotizaciones',
    resumen: 'Exportar a CSV',
    descripcion: 'Los mismos filtros y orden del listado, hasta 20.000 filas.',
    query: conEmisor(esquemaFiltroCotizaciones),
    respuesta: 'csv',
  },
  'GET /cotizaciones': {
    etiqueta: 'Cotizaciones',
    resumen: 'Listar con filtros',
    descripcion:
      'Sin `estado`, todas menos las anuladas. `q` busca por número, RUT o razón social del cliente.',
    query: conEmisor(esquemaFiltroCotizaciones.merge(esquemaPaginacion)),
    respuesta: R.pagina(R.CotizacionListado, 'PaginaCotizaciones'),
  },
  'POST /cotizaciones': {
    etiqueta: 'Cotizaciones',
    resumen: 'Crear',
    descripcion:
      'Las líneas y el receptor se escriben como en `POST /dtes`; los totales se calculan con las mismas reglas. Con `origen` (nombre del sistema e id externo) queda marcada como externa y una segunda llamada con el mismo origen devuelve la que ya existe. Sin `vigenteHasta`, vale `diasVigencia` días (30).',
    cuerpo: conEmisor(esquemaCotizacion),
    respuesta: R.Cotizacion,
    errores: { 400: 'RECEPTOR_NO_EXISTE, PRODUCTO_NO_EXISTE, LINEA_INCOMPLETA' },
  },
  'GET /cotizaciones/:id': {
    etiqueta: 'Cotizaciones',
    resumen: 'Detalle con líneas y los DTE facturados desde ella',
    respuesta: R.Cotizacion,
  },
  'PATCH /cotizaciones/:id': {
    etiqueta: 'Cotizaciones',
    resumen: 'Editar (borrador, enviada, aceptada o vencida)',
    descripcion: 'Lo que viene reemplaza; `null` limpia; `items` reemplaza la lista.',
    cuerpo: esquemaEdicionCotizacion,
    respuesta: R.Cotizacion,
    errores: { 409: 'COTIZACION_CERRADA' },
  },
  'POST /cotizaciones/:id/estado': {
    etiqueta: 'Cotizaciones',
    resumen: 'Cambiar el estado comercial',
    cuerpo: esquemaEstadoCotizacion,
    respuesta: R.Cotizacion,
    errores: { 409: 'COTIZACION_FACTURADA' },
  },
  'POST /cotizaciones/:id/duplicar': {
    etiqueta: 'Cotizaciones',
    resumen: 'Copiar como borrador nuevo',
    respuesta: R.Cotizacion,
  },
  'POST /cotizaciones/:id/facturar': {
    etiqueta: 'Cotizaciones',
    resumen: 'Facturar desde lo cotizado',
    descripcion:
      'Crea un borrador de factura (33), factura exenta (34) o guía (52) con las líneas pedidas (o lo que falte de cada una) y la referencia COT; se revisa y emite con `POST /dtes/{id}/emitir`. La cotización queda `facturada` cuando todas sus líneas se facturaron.',
    cuerpo: esquemaFacturar,
    respuesta: R.Dte,
    errores: {
      400: 'CANTIDAD_EXCEDE, NADA_QUE_FACTURAR, RECEPTOR_INCOMPLETO',
      409: 'COTIZACION_CERRADA',
    },
  },
  'POST /cotizaciones/:id/enviar-correo': {
    etiqueta: 'Cotizaciones',
    resumen: 'Enviar el PDF al cliente',
    descripcion:
      'A `para` o, si no viene, al correo del contacto de la cotización y, sin él, a los correos DTE del cliente. Un borrador pasa a `enviada`.',
    cuerpo: esquemaCorreoCotizacion,
    respuesta: R.Encolado,
    errores: { 409: 'COTIZACION_ANULADA' },
  },
  'GET /cotizaciones/:id/html': {
    etiqueta: 'Cotizaciones',
    resumen: 'HTML de la cotización con la plantilla del emisor',
    respuesta: 'html',
  },
  'GET /cotizaciones/:id/pdf': {
    etiqueta: 'Cotizaciones',
    resumen: 'PDF de la cotización (sin recuadro del SII, timbre ni acuse)',
    respuesta: 'pdf',
  },
  // --- Inventario (ADR-026, etapa 2) ---
  'GET /inventario': {
    etiqueta: 'Inventario',
    resumen: 'Stock y costo de los productos que llevan inventario',
    descripcion:
      'Costo promedio ponderado. Entra con las recepciones de las órdenes de compra y sale al emitir una factura, boleta o guía de venta; la factura que cita una guía no saca otra vez y la nota de crédito que anula devuelve.',
    query: conEmisor(esquemaFiltroInventario),
    respuesta: R.ListadoInventario,
  },
  'GET /inventario/exportar': {
    etiqueta: 'Inventario',
    resumen: 'CSV de lo filtrado',
    query: conEmisor(esquemaFiltroInventario),
    respuesta: 'csv',
  },
  'GET /inventario/por-reponer': {
    etiqueta: 'Inventario',
    resumen: 'Productos por reponer',
    descripcion:
      'Activos que llevan inventario con `stockMinimo` y stock igual o bajo él. `sugerido` lleva el stock al doble del mínimo descontando lo pendiente en órdenes de compra abiertas; `ultimoPrecio` es el último pagado (al proveedor preferido si lo tiene).',
    query: emisorEnQuery,
    respuesta: z.array(R.ProductoPorReponer),
  },
  'GET /inventario/precios-compra': {
    etiqueta: 'Inventario',
    resumen: 'Último precio de compra por proveedor',
    descripcion:
      'De las órdenes de compra no borrador ni anuladas, la más reciente de cada proveedor. Con `proveedorId`, sólo la de ese proveedor.',
    query: conEmisor(esquemaPreciosCompra),
    respuesta: z.array(R.PrecioCompra),
  },
  'GET /inventario/productos/:id': {
    etiqueta: 'Inventario',
    resumen: 'Kardex de un producto',
    descripcion:
      'Saldo, movimientos (lo más reciente primero, paginados) y últimos precios de compra.',
    query: esquemaPaginacion,
    respuesta: R.FichaInventario,
  },
  'POST /inventario/movimientos': {
    etiqueta: 'Inventario',
    resumen: 'Stock inicial o ajuste',
    descripcion:
      'El stock inicial va una vez, antes de cualquier otro movimiento, con su costo unitario. El ajuste lleva el motivo en `nota` y la diferencia (`cantidad`) o lo contado (`stockContado`); si suma, entra a `costoUnitario` o al promedio vigente; si resta, sale al promedio.',
    cuerpo: conEmisor(esquemaMovimiento.innerType()),
    respuesta: R.MovimientoInventario,
    errores: {
      400: 'NOTA_REQUERIDA, SIN_DIFERENCIA, STOCK_INICIAL_INVALIDO',
      409: 'PRODUCTO_SIN_INVENTARIO, STOCK_INICIAL_REPETIDO',
    },
  },
  'POST /inventario/importar': {
    etiqueta: 'Inventario',
    resumen: 'Stock inicial desde CSV',
    descripcion:
      'Columnas `codigo`, `cantidad` y `costo_unitario` (pesos por unidad). Cada fila carga el stock inicial de un producto que todavía no tiene movimientos; si no llevaba inventario, pasa a llevarlo. Con `simular: true` valida y cuenta sin escribir. En la respuesta, `creadas` son los stocks cargados y `actualizadas` los productos que empezaron a llevar inventario.',
    cuerpo: conEmisor(esquemaImportacionStock),
    respuesta: R.ResultadoImportacion,
    errores: { 400: 'CSV_COLUMNAS' },
  },
  // --- Importaciones y gastos sin DTE (ADR-026, etapa 3) ---
  'GET /importaciones/exportar': {
    etiqueta: 'Importaciones',
    resumen: 'Exportar a CSV',
    descripcion:
      'Una fila por carpeta con sus órdenes de compra, proveedores, DIN y total de gastos.',
    query: conEmisor(esquemaFiltroImportaciones),
    respuesta: 'csv',
  },
  'GET /importaciones': {
    etiqueta: 'Importaciones',
    resumen: 'Listar carpetas',
    descripcion: '`q` busca por número de carpeta, nombre o número de DIN.',
    query: conEmisor(esquemaFiltroImportaciones),
    respuesta: z.array(R.ImportacionListado),
  },
  'POST /importaciones': {
    etiqueta: 'Importaciones',
    resumen: 'Crear una carpeta',
    descripcion:
      'Con sus OC (todas en la misma moneda; la primera fija la moneda y propone su tipo de cambio) y los datos de la DIN que se tengan.',
    cuerpo: conEmisor(esquemaCarpetaImportacion),
    respuesta: R.Importacion,
    errores: { 400: 'MONEDA_DISTINTA', 409: 'ORDEN_ANULADA, ORDEN_EN_OTRA_IMPORTACION' },
  },
  'GET /importaciones/:id': {
    etiqueta: 'Importaciones',
    resumen: 'Detalle con OC, gastos, DIN y costeo',
    descripcion:
      'El costeo es el guardado al cerrar o, en una carpeta abierta, el calculado al momento; si todavía no se puede calcular, `errorCosteo` dice por qué.',
    respuesta: R.Importacion,
  },
  'PATCH /importaciones/:id': {
    etiqueta: 'Importaciones',
    resumen: 'Editar nombre, DIN y notas (abierta)',
    cuerpo: esquemaEdicionImportacion,
    respuesta: R.Importacion,
    errores: { 409: 'IMPORTACION_CERRADA' },
  },
  'DELETE /importaciones/:id': {
    etiqueta: 'Importaciones',
    resumen: 'Borrar una carpeta abierta',
    descripcion: 'Sus OC quedan libres; los gastos sin DTE siguen existiendo.',
    respuesta: 'vacia',
    errores: { 409: 'IMPORTACION_CERRADA' },
  },
  'POST /importaciones/:id/ordenes': {
    etiqueta: 'Importaciones',
    resumen: 'Agregar una OC',
    cuerpo: esquemaAgregarOrden,
    respuesta: R.Importacion,
    errores: {
      400: 'MONEDA_DISTINTA',
      409: 'IMPORTACION_CERRADA, ORDEN_ANULADA, ORDEN_EN_OTRA_IMPORTACION',
    },
  },
  'DELETE /importaciones/:id/ordenes/:ordenCompraId': {
    etiqueta: 'Importaciones',
    resumen: 'Quitar una OC',
    respuesta: R.Importacion,
    errores: { 409: 'IMPORTACION_CERRADA, GASTO_DIRECTO_EN_ORDEN' },
  },
  'POST /importaciones/:id/pesos': {
    etiqueta: 'Importaciones',
    resumen: 'Peso de las líneas',
    descripcion: 'Para los gastos que se reparten por peso; `null` lo borra.',
    cuerpo: esquemaPesos,
    respuesta: R.Importacion,
    errores: { 400: 'LINEA_NO_EXISTE', 409: 'IMPORTACION_CERRADA' },
  },
  'POST /importaciones/:id/gastos': {
    etiqueta: 'Importaciones',
    resumen: 'Agregar un gasto',
    descripcion:
      'De Recibidos (`recibidoId`; cuenta su neto y exento, no el IVA), sin DTE (`gastoId` o `gasto` nuevo) o de la DIN (`concepto` y `monto`, como los derechos). `metodo`: `fob` (por omisión), `peso`, `cantidad` o `directo` con `ordenCompraItemId`. Sin `monto`, lo que queda por asignar del documento; entre todas las carpetas no se pasa de él.',
    cuerpo: esquemaGastoImportacion,
    respuesta: R.Importacion,
    errores: {
      400: 'LINEA_NO_EXISTE, TIPO_CAMBIO_REQUERIDO',
      409: 'IMPORTACION_CERRADA, MONTO_EXCEDIDO',
    },
  },
  'DELETE /importaciones/:id/gastos/:gastoId': {
    etiqueta: 'Importaciones',
    resumen: 'Quitar un gasto',
    respuesta: R.Importacion,
    errores: { 409: 'IMPORTACION_CERRADA' },
  },
  'POST /importaciones/:id/cerrar': {
    etiqueta: 'Importaciones',
    resumen: 'Cerrar el costeo',
    descripcion:
      'Con todas las OC recibidas o cerradas y el tipo de cambio de la DIN: guarda el costo final de cada línea (FOB en pesos más su parte de los gastos) y carga al valor del stock la diferencia con lo que entró al costo provisional. Las OC de una carpeta cerrada no reciben ni deshacen recepciones.',
    respuesta: R.Importacion,
    errores: {
      400: 'TIPO_CAMBIO_REQUERIDO, SIN_LINEAS, SIN_PESO, LINEA_DIRECTA, SIN_BASE',
      409: 'IMPORTACION_CERRADA, ORDENES_PENDIENTES',
    },
  },
  'POST /importaciones/:id/reabrir': {
    etiqueta: 'Importaciones',
    resumen: 'Reabrir el costeo',
    descripcion: 'Revierte los ajustes de valor del inventario (el kardex conserva ambos).',
    respuesta: R.Importacion,
    errores: { 409: 'IMPORTACION_ABIERTA' },
  },
  'GET /gastos/categorias': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Categorías de gasto',
    descripcion: 'Las que ya se usan, con cuántos gastos y su monto, más las sugeridas sin uso.',
    query: conEmisor(z.object({})),
    respuesta: z.array(R.CategoriaGasto),
  },
  'GET /gastos/exportar': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Exportar gastos a CSV',
    descripcion:
      'Los mismos filtros del listado, con las columnas que acepta `POST /gastos/importar`.',
    query: conEmisor(esquemaFiltroGastos),
    respuesta: 'csv',
  },
  'POST /gastos/importar': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Importar gastos desde CSV',
    descripcion:
      'Columnas `fecha`, `descripcion` y `monto` (pesos); opcionales `categoria`, `proveedor`, `documento`, `cuenta` (por su nombre), `recurrente` y `notas`. `simular: true` valida sin escribir.',
    cuerpo: conEmisor(esquemaImportacionGastos),
    respuesta: R.ResultadoImportacion,
    errores: { 400: 'CSV_COLUMNAS' },
  },
  'GET /gastos': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Gastos sin DTE',
    descripcion:
      'Arriendo, sueldos, honorarios, comisiones, facturas del extranjero y comprobantes sin XML. `q` busca en la descripción, el proveedor y el documento; `totales` suma todo lo que cumple el filtro.',
    query: conEmisor(esquemaFiltroGastos.merge(esquemaPaginacion)),
    respuesta: R.PaginaGastos,
  },
  'POST /gastos': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Registrar un gasto sin DTE',
    descripcion:
      'En otra moneda lleva `tipoCambio`; `monto` queda en pesos. Con `cuentaId` descuenta del saldo de esa cuenta.',
    cuerpo: conEmisor(esquemaGasto),
    respuesta: R.Gasto,
    errores: {
      400: 'TIPO_CAMBIO_REQUERIDO, PROVEEDOR_NO_EXISTE, CUENTA_NO_EXISTE, CUENTA_INACTIVA',
    },
  },
  'PATCH /gastos/:id': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Editar un gasto sin DTE',
    cuerpo: esquemaEdicionGasto,
    respuesta: R.Gasto,
    errores: { 409: 'GASTO_EN_USO' },
  },
  'DELETE /gastos/:id': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Borrar un gasto sin DTE',
    respuesta: 'vacia',
    errores: { 409: 'GASTO_EN_USO' },
  },
  // --- Órdenes de compra (ADR-026) ---
  'GET /ordenes-compra': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Listar con filtros',
    descripcion:
      'Sin `estado`, todas menos las anuladas. `q` busca por número, RUT, identificación o razón social del proveedor. `totales` suma todo lo filtrado, por moneda.',
    query: conEmisor(esquemaFiltroOrdenesCompra.merge(esquemaPaginacion)),
    respuesta: R.PaginaOrdenesCompra,
  },
  'GET /ordenes-compra/exportar': {
    etiqueta: 'Órdenes de compra',
    resumen: 'CSV de lo filtrado',
    query: conEmisor(esquemaFiltroOrdenesCompra),
    respuesta: 'csv',
  },
  'POST /ordenes-compra': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Crear',
    descripcion:
      'A un proveedor del catálogo (`proveedorId`), que queda marcado como proveedor. Las líneas pueden citar un producto del catálogo (nombre, código y unidad) o ser libres; el precio de compra va siempre en la línea. En CLP los totales siguen las reglas de la factura; en otra moneda llevan dos decimales y no hay IVA.',
    cuerpo: conEmisor(esquemaOrdenCompra),
    respuesta: R.OrdenCompra,
    errores: { 400: 'PROVEEDOR_NO_EXISTE, PROVEEDOR_INACTIVO, PRODUCTO_NO_EXISTE' },
  },
  'GET /ordenes-compra/:id': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Detalle con líneas, recepciones y facturas vinculadas',
    respuesta: R.OrdenCompraDetalle,
  },
  'PATCH /ordenes-compra/:id': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Editar (borrador, enviada o confirmada, sin recepciones)',
    descripcion: 'Lo que viene reemplaza; `null` limpia; `items` reemplaza la lista.',
    cuerpo: esquemaEdicionOrdenCompra,
    respuesta: R.OrdenCompra,
    errores: { 409: 'ORDEN_NO_EDITABLE' },
  },
  'POST /ordenes-compra/:id/estado': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Cambiar el estado',
    descripcion:
      'Borrador, enviada y confirmada entre sí; cerrada desde cualquier estado abierto (aunque falte algo por llegar); anulada sólo sin recepciones. Recibida y recibida parcial las ponen las recepciones.',
    cuerpo: esquemaEstadoOrdenCompra,
    respuesta: R.OrdenCompra,
    errores: { 409: 'TRANSICION_INVALIDA, ORDEN_CON_RECEPCIONES' },
  },
  'POST /ordenes-compra/:id/duplicar': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Copiar como borrador nuevo',
    respuesta: R.OrdenCompra,
  },
  'POST /ordenes-compra/:id/recepciones': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Registrar mercadería recibida',
    descripcion:
      'Las cantidades por línea que llegaron (sin `lineas`, todo lo pendiente). La orden pasa a `recibida_parcial` o `recibida`. Lo que cita un producto con inventario entra al stock al costo neto de la línea en pesos; una orden en otra moneda usa `tipoCambio` o el de la orden.',
    cuerpo: esquemaRecepcion,
    respuesta: R.OrdenCompraDetalle,
    errores: {
      400: 'CANTIDAD_EXCEDE, NADA_QUE_RECIBIR, TIPO_CAMBIO_REQUERIDO',
      409: 'ORDEN_NO_RECIBE, IMPORTACION_CERRADA',
    },
  },
  'DELETE /ordenes-compra/:id/recepciones/:recepcionId': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Deshacer una recepción',
    descripcion:
      'Para corregir un error al registrarla; no en una orden cerrada o anulada. Lo que entró al inventario se revierte (el kardex conserva ambos movimientos).',
    respuesta: R.OrdenCompraDetalle,
    errores: { 409: 'ORDEN_CERRADA' },
  },
  'POST /ordenes-compra/desde-recibido': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Orden desde una factura recibida',
    descripcion:
      'Para una factura (33 o 34) que llegó sin orden previa: crea la orden confirmada con una línea por línea del documento, la vincula y, con `recibir: true`, registra la recepción de todo (requiere también `compras:modificar`). Cada línea lleva el producto del catálogo cuyo código o código de barras coincide con el de la factura; `lineas` cambia el producto, lo quita (`null`) u omite la línea. Si el proveedor no está en el catálogo, se agrega. Con `simular: true` devuelve la propuesta sin escribir.',
    cuerpo: esquemaDesdeRecibido,
    respuesta: z.union([R.OrdenCompraDetalle, R.PropuestaOrdenDesdeRecibido]),
    errores: {
      400: 'TIPO_NO_COMPRA, RECIBIDO_SIN_LINEAS, LINEA_NO_EXISTE, PRODUCTO_NO_EXISTE, SIN_LINEAS',
      403: 'SIN_PERMISO',
      409: 'RECIBIDO_YA_VINCULADO, RECIBIDO_RECLAMADO',
    },
  },
  'POST /ordenes-compra/:id/recibidos': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Vincular una factura del proveedor',
    descripcion:
      'Un documento de Recibidos del mismo RUT. Se vincula solo cuando su XML trae la referencia 801 con el número de la orden.',
    cuerpo: esquemaVincularRecibido,
    respuesta: R.OrdenCompraDetalle,
    errores: { 400: 'PROVEEDOR_DISTINTO', 409: 'ORDEN_NO_VINCULA, RECIBIDO_YA_VINCULADO' },
  },
  'DELETE /ordenes-compra/:id/recibidos/:recibidoId': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Desvincular una factura del proveedor',
    respuesta: R.OrdenCompraDetalle,
  },
  'POST /ordenes-compra/:id/enviar-correo': {
    etiqueta: 'Órdenes de compra',
    resumen: 'Enviar el PDF al proveedor',
    descripcion:
      'A `para` o, si no viene, al correo del contacto de la orden y, sin él, a los correos de la empresa. Un borrador pasa a `enviada`.',
    cuerpo: esquemaCorreoOrdenCompra,
    respuesta: R.Encolado,
    errores: { 409: 'ORDEN_ANULADA' },
  },
  'GET /ordenes-compra/:id/html': {
    etiqueta: 'Órdenes de compra',
    resumen: 'HTML de la orden con la plantilla del emisor',
    respuesta: 'html',
  },
  'GET /ordenes-compra/:id/pdf': {
    etiqueta: 'Órdenes de compra',
    resumen: 'PDF de la orden (plantilla asignada al 801 o la predeterminada)',
    respuesta: 'pdf',
  },

  'POST /dtes/importar': {
    etiqueta: 'Documentos',
    resumen: 'Importar historial emitido en otro sistema',
    descripcion: [
      'Un archivo por llamada, en base64: un DTE suelto, un sobre EnvioDTE o un ZIP con varios. Cada documento se verifica (RUT del emisor, firma XMLDSig y timbre con la llave del CAF) y entra con estado `importado`, sus bytes exactos (ISO-8859-1) y su SHA-256.',
      'Un documento importado nunca se envía al SII, no consume folios, no dispara correo ni webhooks. Reimportar el mismo documento lo informa como `ya_importado` (y agrega el sobre que faltaba). `simular: true` valida y cuenta sin escribir; `crearProductos` crea productos desde las líneas.',
      'El ambiente sale del CAF del timbre; certificación y producción no se mezclan salvo con `AMBIENTE=dev` (ADR-016).',
    ].join('\n\n'),
    cuerpo: conEmisor(esquemaImportacionDte),
    respuesta: R.ResultadoImportacionDte,
  },
  'GET /dtes-sin-xml': {
    etiqueta: 'Documentos',
    resumen: 'Documentos registrados en el SII sin XML (ADR-020)',
    descripcion:
      'Emitidos en un sistema que no dejó los XML, con los datos del registro de ventas del SII. No tienen PDF ni timbre y nunca se envían. `q` busca por razón social, RUT o folio.',
    query: esquemaFiltroSinXml,
    respuesta: R.pagina(R.DteSinXml, 'PaginaDtesSinXml'),
  },
  'POST /dtes-sin-xml/importar': {
    etiqueta: 'Documentos',
    resumen: 'Importar el detalle de ventas del RCV como documentos sin XML',
    descripcion: [
      'Uno o más CSV de «Descargar Detalles» del Registro de Compras y Ventas (ventas), como texto. Se guardan las facturas y notas (33, 34, 56, 61); boletas y resúmenes se omiten. Las columnas se reconocen por nombre.',
      'Un folio que ya tiene XML no se toca (si el total difiere, queda un aviso); uno ya cargado sin XML no se repite. `simular: true` lee y compara sin guardar. Un XML importado después reemplaza al registro sin XML del mismo folio, y el asignador de folios los salta.',
    ].join('\n\n'),
    cuerpo: esquemaImportacionSinXml,
    respuesta: R.ResultadoImportacionSinXml,
    errores: { 400: 'SOLO_PRODUCCION' },
  },
  'GET /dtes/:id': {
    etiqueta: 'Documentos',
    resumen: 'Detalle con ítems, referencias y envíos al SII',
    respuesta: R.Dte,
  },
  'PATCH /dtes/:id': {
    etiqueta: 'Documentos',
    resumen: 'Editar un borrador',
    descripcion: [
      'Sólo en estado `borrador`. Lo que viene reemplaza y lo que no viene se conserva; `null` limpia un campo opcional (`fechaVencimiento`, `descuentoGlobalPorcentaje`, `guia`, `observaciones`). `items` y `referencias`, si vienen, reemplazan la lista completa; el receptor se resuelve como en `POST /dtes`.',
      'Los totales se recalculan siempre en el servidor y queda el evento `editado` con los campos cambiados y el total antes y después. `Idempotency-Key` es opcional: con ella, un reintento devuelve la misma respuesta sin otra edición.',
    ].join('\n\n'),
    cuerpo: esquemaEdicion,
    respuesta: R.Dte,
    errores: { 409: 'DTE_INMUTABLE, IDEMPOTENCIA_EN_CURSO', 422: 'IDEMPOTENCY_KEY_REUTILIZADA' },
  },
  'POST /dtes/:id/descartar': {
    etiqueta: 'Documentos',
    resumen: 'Descartar un borrador',
    descripcion:
      'Sólo en estado `borrador`. No se borra: queda en estado `descartado` con su historial (evento `descartado` con el motivo). No se edita ni se emite, y no aparece en `GET /dtes` salvo con `estado=descartado`.',
    cuerpo: esquemaDescarte,
    respuesta: R.Dte,
    errores: { 409: 'DTE_INMUTABLE' },
  },
  'GET /dtes/:id/eventos': {
    etiqueta: 'Documentos',
    resumen: 'Historial interno del documento',
    respuesta: z.array(R.DteEvento),
  },
  'POST /dtes/:id/emitir': {
    etiqueta: 'Documentos',
    resumen: 'Emitir un borrador',
    descripcion:
      'Asigna folio, timbra y firma; encola el envío al SII y el PDF. Exige `Idempotency-Key`. Dos emisiones simultáneas nunca consumen dos folios: la segunda recibe 409 `DTE_INMUTABLE`.',
    respuesta: R.Dte,
    idempotente: true,
    errores: { 409: 'DTE_INMUTABLE, SIN_FOLIOS, CAF_VENCIDO, EMISOR_SIN_RESOLUCION' },
  },
  'POST /dtes/:id/reenviar-sii': {
    etiqueta: 'Documentos',
    resumen: 'Volver a encolar el envío al SII',
    descripcion: 'Para un documento emitido, enviado o rechazado (corrección o contingencia).',
    respuesta: R.Encolado,
    errores: { 409: 'NO_REENVIABLE, DTE_IMPORTADO' },
  },
  'POST /dtes/:id/enviar-correo': {
    etiqueta: 'Documentos',
    resumen: 'Enviar XML y PDF por correo',
    descripcion:
      'Al receptor o a `para`. El envío automático tras la aceptación del SII no necesita esta llamada.',
    cuerpo: esquemaCorreo,
    respuesta: R.Encolado,
    errores: { 409: 'DTE_NO_EMITIDO, DTE_IMPORTADO' },
  },
  'GET /dtes/:id/xml': {
    etiqueta: 'Documentos',
    resumen: 'XML firmado (bytes ISO-8859-1)',
    query: z.object({
      sobre: z
        .enum(['sii', 'cliente'])
        .optional()
        .openapi({ description: 'El EnvioDTE para el SII o para el cliente en vez del DTE' }),
    }),
    respuesta: 'xml',
  },
  'GET /dtes/:id/html': {
    etiqueta: 'Representación impresa',
    resumen: 'Representación impresa en HTML',
    query: copia,
    respuesta: 'html',
  },
  'GET /dtes/:id/pdf': {
    etiqueta: 'Representación impresa',
    resumen: 'Representación impresa en PDF',
    query: copia.extend({
      regenerar: z.enum(['1']).optional().openapi({ description: 'Ignorar el PDF guardado' }),
    }),
    respuesta: 'pdf',
  },
  'GET /dtes/:id/pdf/:nombre': {
    etiqueta: 'Representación impresa',
    resumen: 'PDF con nombre de archivo',
    descripcion:
      'El mismo PDF; `nombre` (por ejemplo `Factura 1250 - Cliente.pdf`) es el que propone el navegador al guardarlo.',
    query: copia.extend({
      regenerar: z.enum(['1']).optional().openapi({ description: 'Ignorar el PDF guardado' }),
    }),
    respuesta: 'pdf',
  },

  // --- Envíos al SII ---
  'GET /envios-sii': {
    etiqueta: 'Envíos al SII',
    resumen: 'Últimos 100 sobres enviados',
    query: emisorEnQuery,
    respuesta: z.array(R.EnvioListado),
  },
  'GET /envios-sii/pendientes': {
    etiqueta: 'Envíos al SII',
    resumen: 'Documentos sin estado final del SII (contingencia)',
    descripcion:
      'Documentos propios emitidos o enviados al SII sin respuesta final, del más antiguo al más nuevo, con su último envío y si la cola los tiene en curso.',
    query: emisorEnQuery,
    respuesta: z.array(R.EnvioPendiente),
  },
  'GET /envios-sii/:id': {
    etiqueta: 'Envíos al SII',
    resumen: 'Envío con las respuestas crudas del SII',
    respuesta: R.Envio,
  },
  'POST /envios-sii/:id/consultar-estado': {
    etiqueta: 'Envíos al SII',
    resumen: 'Consultar el estado ahora',
    respuesta: R.Encolado,
  },

  // --- Webhooks ---
  'GET /emisores/:emisorId/webhooks': {
    etiqueta: 'Webhooks',
    resumen: 'Webhooks del emisor',
    respuesta: z.array(R.Webhook),
  },
  'POST /emisores/:emisorId/webhooks': {
    etiqueta: 'Webhooks',
    resumen: 'Registrar un webhook',
    descripcion: 'El secreto `whsec_…` para verificar la firma se muestra sólo en esta respuesta.',
    cuerpo: esquemaCrearWebhook,
    respuesta: R.WebhookCreado,
  },
  'PATCH /webhooks/:id': {
    etiqueta: 'Webhooks',
    resumen: 'Editar o desactivar',
    cuerpo: esquemaEditarWebhook,
    respuesta: R.Webhook,
  },
  'POST /webhooks/:id/rotar-secreto': {
    etiqueta: 'Webhooks',
    resumen: 'Rotar el secreto de firma',
    descripcion: 'El anterior deja de valer de inmediato.',
    respuesta: R.SecretoWebhook,
  },
  'POST /webhooks/:id/probar': {
    etiqueta: 'Webhooks',
    resumen: 'Enviar un evento webhook.prueba',
    respuesta: R.WebhookEntrega,
    errores: { 409: 'WEBHOOK_INACTIVO' },
  },
  'GET /webhooks/:id/entregas': {
    etiqueta: 'Webhooks',
    resumen: 'Últimas entregas',
    query: z.object({
      estado: z.enum(['pendiente', 'entregada', 'fallida']).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
    respuesta: z.array(R.WebhookEntrega),
  },
  'POST /webhooks/entregas/:id/reintentar': {
    etiqueta: 'Webhooks',
    resumen: 'Reintentar una entrega ahora',
    respuesta: R.WebhookEntrega,
    errores: { 409: 'YA_ENTREGADA' },
  },

  // --- Portal del SII (ADR-017) ---
  'POST /emisores/consultar-sii': {
    etiqueta: 'Portal del SII',
    resumen: 'Datos del contribuyente y resolución según el SII',
    descripcion: [
      'Entra al portal del SII con el certificado digital (sin clave tributaria) y devuelve razón social, giro, actividades, domicilio y la resolución del ambiente pedido (Maullin y Palena tienen números distintos), más la ficha de contribuyente autorizado con su casilla de intercambio. No guarda nada: la pantalla crea el emisor con `POST /emisores` y carga el certificado.',
      'Espera la respuesta del SII (unos segundos). Un error del portal responde 502 con `SII_<CODIGO>` y el texto del SII tal cual: `SII_CAPTCHA`, `SII_BLOQUEO_WAAP`, `SII_LIMITE_SESIONES`, `SII_CERTIFICADO_NO_HABILITADO`, `SII_RED`…',
    ].join('\n\n'),
    cuerpo: esquemaConsultaEmisorSii,
    respuesta: R.ConsultaEmisorSii,
    errores: { 400: 'CERTIFICADO_INVALIDO', 502: 'SII_*' },
  },
  'GET /emisores/:emisorId/contribuyentes/:rut': {
    etiqueta: 'Portal del SII',
    resumen: 'Autocompletado por RUT (ADR-027)',
    descripcion: [
      'Datos de un contribuyente para crear su ficha sin escribirlos. Si el RUT ya está registrado devuelve esa ficha con `empresaId` y no consulta afuera. Si no, cada dato sale de la primera fuente que lo tiene: el último documento recibido de ese RUT (el emisor tal como se declaró en su XML), el último que se le emitió, la ficha pública de contribuyente autorizado del SII (razón social y casilla de intercambio, con el certificado del emisor, sólo si falta alguna de las dos) y, con `externo=true`, el agente que busca el RUT en la web (Claude con búsqueda web, sólo personas jurídicas; `enlaces` dice de qué página salió cada dato) y después SimpleAPI-RUT, si están configurados.',
      'Un SII o un proveedor que no responde no es un error: la respuesta trae lo que haya y el motivo en `avisos`. La búsqueda web tarda de 10 a 30 segundos (SimpleAPI, hasta dos minutos) y cobra por consulta; `externoDisponible` dice si hay a quién preguntarle por ese RUT. Las respuestas remotas se recuerdan en memoria (12 horas el SII, 7 días la búsqueda web y el proveedor).',
    ].join('\n\n'),
    query: esquemaAutocompletar.pick({ sii: true, externo: true }),
    respuesta: R.DatosContribuyente,
  },
  'POST /emisores/:emisorId/tareas-sii/respaldo': {
    etiqueta: 'Portal del SII',
    resumen: 'Traer desde el SII (respaldo del sistema gratuito)',
    descripcion: [
      'Crea una tarea que el worker ejecuta en segundo plano con el certificado activo del emisor: baja del «Respaldo de DTE» del SII los XML emitidos (al historial, por el importador: origen `SII_GRATUITO`) y recibidos (a la bandeja de recibidos) del rango, de 20 en 20, y al final consulta la casilla de intercambio de los clientes de lo descargado. El avance, en `GET /tareas-sii/{id}`.',
      'El respaldo existe sólo en producción: una instalación de certificación responde 409 `RESPALDO_SOLO_PRODUCCION`. Una tarea a la vez por emisor (409 `TAREA_SII_EN_CURSO`). Volver a lanzarla no duplica nada.',
    ].join('\n\n'),
    cuerpo: esquemaTareaRespaldo,
    respuesta: R.TareaSii,
    errores: { 409: 'RESPALDO_SOLO_PRODUCCION, TAREA_SII_EN_CURSO' },
  },
  'POST /emisores/:emisorId/tareas-sii/casillas': {
    etiqueta: 'Portal del SII',
    resumen: 'Casillas de intercambio de los clientes según el SII',
    descripcion:
      'Tarea del worker: consulta en el SII la ficha de contribuyente autorizado de cada cliente (todos los activos con RUT de empresa, o `empresaIds`) y agrega su casilla de intercambio a los correos DTE con origen `sii`, sin borrar ni desactivar los que ya tiene.',
    cuerpo: esquemaTareaCasillas,
    respuesta: R.TareaSii,
    errores: { 409: 'TAREA_SII_EN_CURSO' },
  },
  'POST /emisores/:emisorId/tareas-sii/registro': {
    etiqueta: 'Portal del SII',
    resumen: 'Totales oficiales del Registro de Compras y Ventas (ADR-024)',
    descripcion:
      'Tarea del worker: en una sesión corta con el certificado consulta, para cada mes de `desde` a `hasta` (AAAA-MM, hasta 12), los totales oficiales del RCV por tipo de documento: ventas en registro y compras en registro, pendiente, no incluir y reclamado. Los guarda en las secciones del registro (`GET /registro/{periodo}`). El detalle por documento pide captcha en sii.cl y se sube como CSV (`POST /registro/cargar`). Sólo producción (409 `RCV_SOLO_PRODUCCION`).',
    cuerpo: esquemaTareaRegistro,
    respuesta: R.TareaSii,
    errores: { 409: 'RCV_SOLO_PRODUCCION, TAREA_SII_EN_CURSO' },
  },
  'GET /emisores/:emisorId/folios/sii': {
    etiqueta: 'Portal del SII',
    resumen: 'Folios de un tipo según el SII (ADR-028)',
    descripcion: [
      'Con el certificado del emisor, en su ambiente (Maullin o Palena): el tope de timbraje (`maxAutor`, `foliosDisp`, `bloqueado`) y los rangos timbrados que el SII lista con folios sin usar. Cada rango trae `anulables`: los tramos sin documento, sin asignar, sin anulación registrada y fuera de la parte sin usar de un CAF activo. `anuladosSemestre` cuenta lo anulado en los últimos 6 meses, que el SII descuenta del cupo. No cambia nada. Sólo admin.',
      'Espera al SII (unos segundos). 409 `TAREA_SII_EN_CURSO` si el worker está usando el portal; un error del portal responde 502 `SII_<CODIGO>` con el texto del SII.',
    ].join('\n\n'),
    query: esquemaConsultaFoliosSii,
    respuesta: R.FoliosSii,
    errores: { 409: 'TAREA_SII_EN_CURSO', 502: 'SII_*' },
  },
  'POST /emisores/:emisorId/tareas-sii/timbraje': {
    etiqueta: 'Portal del SII',
    resumen: 'Pedir un CAF al SII o recuperarlo (ADR-028)',
    descripcion: [
      '`modo: solicitar` pide `cantidad` folios (o lo que el SII dé desde `minCantidad`) y carga el CAF como `POST /emisores/{id}/caf`, sin escribirlo en disco. No se reintenta sola: pedir dos veces timbra dos rangos.',
      'Si la tarea falla con `INDETERMINADO`, `RED` o `INTERRUMPIDA`, el SII pudo haber autorizado igual: `modo: recuperar` vuelve a bajar, sin gastar cupo, el único rango autorizado por sobre todo lo conocido del tipo. Si hay más de uno, los lista en `detalle` y no carga ninguno. Sólo admin.',
    ].join('\n\n'),
    cuerpo: esquemaTareaTimbraje,
    respuesta: R.TareaSii,
    errores: { 400: 'AMBIENTE_INSTALACION, VALIDACION', 409: 'TAREA_SII_EN_CURSO' },
  },
  'POST /emisores/:emisorId/tareas-sii/anulacion': {
    etiqueta: 'Portal del SII',
    resumen: 'Anular folios en el SII (ADR-028)',
    descripcion:
      'Anula en el SII exactamente los folios `desde`–`hasta` y registra lo anulado como `POST /emisores/{id}/folios/anulados`, con la fecha del día. Antes de crear la tarea y otra vez antes de llamar al SII, rechaza el tramo si algún folio tiene documento, está asignado, ya está anulado o es de la parte sin usar de un CAF activo (409 `FOLIO_NO_ANULABLE`, con el detalle por motivo). Si el tramo tiene folios que no son de un CAF cargado (timbrados con otro sistema), exige `confirmaOtroSistema: true` (409 `FOLIOS_DE_OTRO_SISTEMA`): de esos folios sólo se conoce lo importado. Lo que el SII ya había recibido (`recepcionado`) no se anula y queda en `detalle`. Sólo admin.',
    cuerpo: esquemaTareaAnulacion,
    respuesta: R.TareaSii,
    errores: { 409: 'FOLIO_NO_ANULABLE, FOLIOS_DE_OTRO_SISTEMA, TAREA_SII_EN_CURSO' },
  },
  'GET /emisores/:emisorId/tareas-sii': {
    etiqueta: 'Portal del SII',
    resumen: 'Últimas 20 tareas con el SII',
    respuesta: z.array(R.TareaSii),
  },
  'GET /tareas-sii/:id': {
    etiqueta: 'Portal del SII',
    resumen: 'Estado y avance de una tarea',
    respuesta: R.TareaSii,
  },

  // --- Recibidos (ADR-018) ---
  'GET /recibidos': {
    etiqueta: 'Recibidos',
    resumen: 'Bandeja de documentos recibidos',
    descripcion:
      'DTE de proveedores llegados a la casilla de intercambio o traídos del SII, verificados (firma y timbre). `estado=vigentes`: pendientes con el plazo de reclamo abierto (8 días corridos desde la recepción), por vencimiento. `orden` y `direccion` cambian la columna; `periodo`: mes AAAA-MM; `monto_min`/`monto_max` sobre el total.',
    query: esquemaFiltroRecibidos.merge(esquemaPaginacion),
    respuesta: R.pagina(R.Recibido, 'PaginaRecibidos'),
  },
  'GET /recibidos/resumen': {
    etiqueta: 'Recibidos',
    resumen: 'Totales de lo filtrado y cuántos faltan por completar',
    descripcion: 'Los mismos parámetros que la bandeja. Las notas de crédito restan.',
    query: esquemaFiltroRecibidos,
    respuesta: R.ResumenRecibidos,
  },
  'GET /recibidos/exportar': {
    etiqueta: 'Recibidos',
    resumen: 'CSV de lo filtrado',
    descripcion: 'Los mismos parámetros y el mismo orden que la bandeja; hasta 20.000 filas.',
    query: esquemaFiltroRecibidos,
    respuesta: 'csv',
  },
  'POST /recibidos/completar-lineas': {
    etiqueta: 'Recibidos',
    resumen: 'Extraer líneas, referencias e impuestos de los recibidos antiguos',
    descripcion:
      'De a `limite` (200), desde el XML guardado; repetir hasta que `pendientes` sea 0. Los recibidos nuevos ya llegan con sus líneas.',
    cuerpo: z.object({
      emisorId: z.string().uuid().optional(),
      limite: z.number().int().min(1).max(1000).default(200),
    }),
    respuesta: R.ResultadoCompletarLineas,
  },
  'GET /recibidos/:id': {
    etiqueta: 'Recibidos',
    resumen: 'Detalle de un documento recibido, con sus líneas, referencias e impuestos',
    respuesta: R.RecibidoDetalle,
  },
  'GET /recibidos/:id/xml': {
    etiqueta: 'Recibidos',
    resumen: 'XML recibido, o el acuse de recibo devuelto (`?acuse=1`)',
    query: z.object({ acuse: z.enum(['1', 'true']).optional() }),
    respuesta: 'xml',
  },
  'POST /recibidos/:id/registrar': {
    etiqueta: 'Recibidos',
    resumen: 'Registrar aceptación o reclamo',
    descripcion:
      'Registra la decisión comercial (quién y cuándo) sin tocar el SII: para guías y notas, que el SII no tramita, o lo hecho a mano en sii.cl. Para facturas, `POST /recibidos/{id}/sii`. `pendiente` deshace el registro, salvo que el SII ya tenga una acción registrada (`TRAMITADO_EN_SII`).',
    cuerpo: esquemaRegistroRecibido,
    respuesta: R.Recibido,
    errores: { 409: 'SIN_CAMBIO, TRAMITADO_EN_SII' },
  },
  'POST /recibidos/:id/sii': {
    etiqueta: 'Recibidos',
    resumen: 'Aceptar o reclamar ante el SII',
    descripcion:
      'Registra la acción en el Registro de Aceptación o Reclamo del SII (WSRECLAMO) con el certificado del emisor y deja la decisión en la bandeja. `ACD` acepta el contenido, `ERM` otorga el recibo de mercaderías o servicios, `RCD` reclama el contenido, `RFP` y `RFT` reclaman la falta parcial o total de mercaderías. **Es definitiva**: el SII no la deshace. Sólo facturas 33, 34 y 43, dentro de 8 días desde que el SII las recibió. Espera la respuesta del SII. Si el SII no la registra responde 422 con su código y texto; si no responde, 502 `SII_SIN_RESPUESTA` (no se sabe si quedó: consultar los eventos antes de reintentar). Cada intento queda en `tramitesSii` del detalle.',
    cuerpo: esquemaTramiteSii,
    respuesta: R.RecibidoDetalle,
    errores: {
      400: 'TIPO_NO_RECLAMABLE, AMBIENTE_INSTALACION',
      422: 'SII_RECHAZA, SII_REINTENTAR',
      502: 'SII_SIN_RESPUESTA',
    },
  },
  'POST /recibidos/:id/sii/consultar': {
    etiqueta: 'Recibidos',
    resumen: 'Eventos de aceptación o reclamo en el SII',
    descripcion:
      'Trae del SII los eventos del documento (aceptación, recibo, reclamos y notas de crédito que lo referencian) y los guarda en `siiEventos`. Si el SII tiene una decisión que la bandeja no, la bandeja se pone al día.',
    respuesta: R.RecibidoDetalle,
    errores: {
      400: 'TIPO_NO_RECLAMABLE',
      422: 'SII_RECHAZA',
      502: 'SII_SIN_RESPUESTA',
    },
  },

  // --- Registro de Compras y Ventas e IVA (ADR-024) ---
  'GET /registro/periodos': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Meses con registro cargado o declaración anotada',
    query: emisorEnQuery,
    respuesta: R.RcvPeriodos,
  },
  'GET /registro/config': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Configuración del IVA del emisor',
    descripcion:
      'Día de pago del F29 (12, o 20 si se declara por internet y se paga en línea), tasa de PPM opcional y remanente de crédito fiscal con que parte el sistema.',
    query: emisorEnQuery,
    respuesta: R.ConfigIva,
  },
  'PUT /registro/config': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Guardar la configuración del IVA',
    cuerpo: conEmisor(esquemaConfigIva),
    respuesta: R.ConfigIva,
  },
  'POST /registro/cargar': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Subir el detalle del RCV descargado de sii.cl',
    descripcion: [
      'Uno o más CSV de «Descargar Detalles» del Registro de Compras y Ventas, como texto. Período, operación y estado se leen del nombre que pone el SII (`RCV_VENTA_<rut>_<AAAAMM>.csv`, `RCV_COMPRA_<ESTADO>_<rut>_<AAAAMM>.csv`) o se indican a mano con un solo archivo. El RUT del nombre debe ser el del emisor.',
      'Cada archivo reemplaza el detalle de su sección (mes, ventas o compras, estado) y rehace la cuadratura con lo propio: ventas contra `dtes` y `dtes_sin_xml` por tipo y folio; compras contra `dtes_recibidos` por RUT, tipo y folio. `simular: true` lee y cuadra sin guardar. Sólo producción (400 `SOLO_PRODUCCION` en certificación).',
    ].join('\n\n'),
    cuerpo: esquemaCargaRcv,
    respuesta: R.ResultadoCargaRcv,
    errores: { 400: 'SOLO_PRODUCCION' },
  },
  'GET /registro/:periodo': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'El RCV de un mes: secciones, totales oficiales, propios y cuadratura',
    descripcion:
      '`periodo` AAAA-MM. Por sección (ventas en registro; compras en registro, pendiente, no incluir y reclamado): totales oficiales traídos con el certificado, totales del detalle cargado y conteo de la cuadratura. `propios`: lo emitido (con y sin XML) y lo recibido ese mes. `soloPropio`: lo nuestro que el SII no lista (sólo cuando hay detalle cargado).',
    query: emisorEnQuery,
    respuesta: R.RcvPeriodo,
  },
  'GET /registro/:periodo/documentos': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Detalle del RCV documento a documento, con su cuadratura',
    query: esquemaFiltroRcvDocumentos.omit({ periodo: true }),
    respuesta: R.pagina(R.RcvDocumento, 'PaginaRcvDocumentos'),
  },
  'GET /registro/:periodo/cierre': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Asistente «Cerrar mes»',
    descripcion:
      'Estado de cada paso del cierre del período en producción: ventas cuadradas con el registro del SII (sin borradores, documentos sin respuesta ni rechazados), compras decididas en el SII, recibidos decididos en la bandeja, IVA calculado y F29 declarado. Cada paso trae `estado` (`listo`, `pendiente`, `sin_datos` o `aviso`), un resumen, lo que falta y la pantalla donde se resuelve. No guarda nada: se recalcula en cada consulta.',
    query: emisorEnQuery,
    respuesta: R.CierreMes,
  },
  'GET /registro/:periodo/iva': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'IVA del F29 estimado para el mes',
    descripcion: [
      'Débito fiscal (ventas en el registro: 33, 39, 56 suman; 61 resta) menos crédito fiscal (compras en registro: IVA recuperable y de activo fijo; sin el no recuperable; el de uso común aparte) menos el remanente del mes anterior (lo declarado, o el remanente inicial configurado, o lo estimado el mes anterior). PPM opcional sobre los ingresos brutos. Fecha de pago el día configurado del mes siguiente.',
      'Es una estimación hasta que coincide con la propuesta de F29 del SII: `avisos` dice qué faltó o qué se supuso. `porDecidir`: compras pendientes de acuse y recibidos sin decidir en la bandeja.',
    ].join('\n\n'),
    query: emisorEnQuery,
    respuesta: R.CalculoIva,
  },
  'GET /registro/:periodo/exportar': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Detalle del mes para el contador, en CSV o Excel',
    descripcion:
      '`formato=xlsx`: una hoja por sección más una hoja «IVA» con el cálculo. `operacion` limita a ventas o compras. 404 si no hay detalle cargado.',
    query: esquemaExportarRcv,
    respuesta: 'csv',
  },
  'PUT /registro/:periodo/f29': {
    etiqueta: 'Registro de compras y ventas',
    resumen: 'Anotar la propuesta del SII y lo declarado',
    descripcion:
      'Para comparar la estimación con la propuesta de F29 y encadenar el remanente real: `declarado.remanenteSiguiente` del mes anterior es el remanente con que parte el cálculo del siguiente. Lo que no viene se conserva; `null` lo borra.',
    cuerpo: esquemaF29,
    respuesta: R.F29Periodo,
  },

  // --- Historial e inteligencia de negocios (ADR-022, fase 6) ---
  'GET /inicio': {
    etiqueta: 'Reportes',
    resumen: 'Inicio: pendientes, alertas, últimos clientes e indicadores del mes',
    descripcion:
      'Cada sección sale sólo si quien pregunta puede ver su área (ADR-033); `null` si no.',
    query: esquemaConsultaInicio,
    respuesta: R.Inicio,
  },
  // --- Cobros y pagos ---
  'GET /tesoreria/cuentas': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Cuentas de tesorería',
    descripcion:
      'Caja, cuentas bancarias y otras, con su saldo: el inicial más lo cobrado, menos lo pagado y los gastos sin DTE con esa cuenta, desde la fecha del saldo inicial y sin los pagos anulados.',
    query: esquemaEmisorPagos,
    respuesta: z.array(R.CuentaTesoreria),
  },
  'POST /tesoreria/cuentas': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Crear una cuenta de tesorería',
    cuerpo: esquemaCuenta,
    respuesta: R.CuentaTesoreria,
    errores: { 409: 'CUENTA_REPETIDA' },
  },
  'PATCH /tesoreria/cuentas/:id': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Editar una cuenta de tesorería',
    descripcion: 'Una cuenta con pagos no se borra: se desactiva con `activa: false`.',
    cuerpo: esquemaEdicionCuenta,
    respuesta: R.CuentaTesoreria,
    errores: { 409: 'CUENTA_REPETIDA' },
  },
  'GET /pagos': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Cobros y pagos registrados',
    descripcion:
      'Lo más reciente primero, con su reparto entre documentos. Sin `anulados=si`, sólo los vigentes.',
    query: esquemaFiltroPagos.merge(esquemaPaginacion),
    respuesta: R.pagina(R.Pago, 'PaginaPagos'),
  },
  'GET /pagos/documentos': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Documentos por cobrar o por pagar',
    descripcion: [
      '`sentido=cobro`: facturas, boletas y notas de débito emitidas; `sentido=pago`: facturas y notas de débito recibidas (no las reclamadas). Del ambiente del emisor.',
      'Saldo = total − notas de crédito que lo citan − lo asignado en pagos vigentes. Vence en `fechaVencimiento` o, sin ella, en la emisión más los días de crédito de la contraparte si compra a crédito. Lo emitido o recibido antes de `pagosDesde` se da por pagado. Ordenados por vencimiento; hasta 1000 (`truncado`).',
    ].join('\n\n'),
    query: esquemaFiltroDocumentos,
    respuesta: R.DocumentosPorPagar,
  },
  'GET /pagos/config': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Configuración de cobros y pagos',
    descripcion: 'Desde cuándo se registran y la plantilla del recordatorio de cobro.',
    query: esquemaEmisorPagos,
    respuesta: R.ConfigPagos,
  },
  'PUT /pagos/config': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Guardar la configuración de cobros y pagos',
    descripcion:
      'Lo emitido o recibido antes de `pagosDesde` se da por pagado (historial cobrado fuera de la aplicación); `null`: todo cuenta. `plantillaRecordatorio` admite `{cliente}`, `{documentos}`, `{total}`, `{vencido}` y `{empresa}`; `null` vuelve a la de la aplicación. Lo que no viene no cambia.',
    cuerpo: esquemaConfigPagos,
    respuesta: R.ConfigPagos,
  },
  'POST /bancos/cartolas': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Importar una cartola',
    descripcion:
      'El archivo tal como lo entrega el banco, en base64: MT940, Excel (.xlsx) o CSV con columnas de fecha, glosa, cargos y abonos (o monto) y, si viene, saldo; los encabezados se buscan en las primeras 40 filas. Santander tiene lector propio (CSV y TXT). Un Excel con clave se abre en memoria con `clave`, con la guardada de la cuenta o con las claves que suelen salir del RUT de la empresa (últimos cuatro dígitos antes del verificador, primeros cuatro, RUT sin verificador); si ninguna sirve, responde `CARTOLA_CON_CLAVE`, y la que lo abre se guarda cifrada si `recordarClave`. Para otro banco, `mapeo` dice qué columna es cada dato; al importar de verdad se guarda para la cuenta y las próximas cartolas se leen igual. Un movimiento que ya llegó en otra cartola de la cuenta no se repite (`duplicados`). Con columna de saldo o en MT940, revisa que los saldos cuadren y avisa si no. `simular: true` lee sin guardar.',
    cuerpo: esquemaImportarCartola,
    respuesta: R.ResultadoCartola,
    errores: {
      400: 'CARTOLA_ILEGIBLE, CARTOLA_SIN_COLUMNAS, CARTOLA_CON_CLAVE, ARCHIVO_GRANDE, CUENTA_INACTIVA',
      404: 'CUENTA_NO_EXISTE',
      409: 'CARTOLA_REPETIDA',
    },
  },
  'POST /bancos/cartolas/vista-previa': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Ver las primeras filas de una cartola',
    descripcion:
      'Para elegir las columnas a mano: las primeras 25 filas como texto, las columnas guardadas para la cuenta y las que se proponen (las guardadas o las reconocidas por su nombre). Si el banco tiene lector propio (MT940, Santander), `lectorPropio` lo dice y no hay que elegir nada. No guarda nada.',
    cuerpo: esquemaVistaPreviaCartola,
    respuesta: R.VistaPreviaCartola,
    errores: { 400: 'CARTOLA_ILEGIBLE, ARCHIVO_GRANDE, CUENTA_INACTIVA', 404: 'CUENTA_NO_EXISTE' },
  },
  'DELETE /bancos/cuentas/:id/clave-cartola': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Olvidar la clave de cartola de una cuenta',
    descripcion:
      'La próxima cartola protegida se intenta abrir con las claves que suelen salir del RUT de la empresa y, si ninguna sirve, pide la clave.',
    query: esquemaEmisorBancos,
    respuesta: 'vacia',
    errores: { 404: 'CUENTA_NO_EXISTE' },
  },
  'DELETE /bancos/cuentas/:id/columnas': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Olvidar las columnas de cartola de una cuenta',
    descripcion: 'La próxima cartola vuelve a reconocer las columnas por su nombre.',
    query: esquemaEmisorBancos,
    respuesta: 'vacia',
    errores: { 404: 'CUENTA_NO_EXISTE' },
  },
  'GET /bancos/cartolas': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Cartolas importadas',
    descripcion: 'Las 200 más recientes, con cuántos movimientos quedan pendientes.',
    query: esquemaFiltroCartolas,
    respuesta: z.array(R.Cartola),
  },
  'DELETE /bancos/cartolas/:id': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Borrar una cartola',
    descripcion: 'Con sus movimientos, si ninguno está conciliado.',
    respuesta: 'vacia',
    errores: { 409: 'CARTOLA_CONCILIADA' },
  },
  'GET /bancos/movimientos': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Movimientos bancarios',
    descripcion:
      'Por cuenta, cartola, estado, fechas o texto en la glosa o el documento, con totales por estado.',
    query: esquemaFiltroMovimientos.merge(esquemaPaginacion),
    respuesta: R.PaginaMovimientosBancarios,
  },
  'GET /bancos/fuentes': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Fuentes automáticas de movimientos',
    descripcion:
      'Si el conector opcional con Fintoc está activo (variable `FINTOC_SECRET_KEY`). Apagado por omisión.',
    respuesta: R.FuentesBancarias,
  },
  'PUT /bancos/cuentas/:id/fintoc': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Conectar una cuenta a Fintoc',
    descripcion:
      'Guarda el id de la cuenta en Fintoc y su link token (cifrado con MASTER_KEY; nunca se devuelve). Sólo con el conector activo.',
    cuerpo: esquemaConectarFintoc,
    respuesta: R.ConexionFintoc,
    errores: { 400: 'FINTOC_DESHABILITADO, CUENTA_INACTIVA', 404: 'CUENTA_NO_EXISTE' },
  },
  'DELETE /bancos/cuentas/:id/fintoc': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Desconectar una cuenta de Fintoc',
    descripcion: 'Borra el id y el link token guardados. Los movimientos ya traídos quedan.',
    query: esquemaEmisorBancos,
    respuesta: 'vacia',
  },
  'POST /bancos/cuentas/:id/fintoc/sincronizar': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Traer movimientos desde Fintoc',
    descripcion:
      'Pide a Fintoc los movimientos entre `desde` y `hasta` (por omisión, desde 3 días antes de la última sincronización o 30 días atrás, hasta hoy) y los guarda como una cartola más (formato `fintoc`): lo repetido no se duplica. Si la misma cuenta también recibe cartolas a mano, un movimiento puede llegar con otra glosa y repetirse: use una sola fuente por cuenta.',
    cuerpo: esquemaSincronizarFintoc,
    respuesta: R.ResultadoCartola,
    errores: { 400: 'FINTOC_DESHABILITADO, FINTOC_SIN_CONECTAR, FINTOC_ERROR' },
  },
  'GET /bancos/sugerencias': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Sugerencias de conciliación',
    descripcion:
      'Para cada movimiento pendiente (hasta 200, los más antiguos primero), hasta 5 sugerencias con puntaje de 0 a 100 y sus motivos: una regla aprendida por la glosa, un cobro o pago ya registrado por el mismo monto, un documento abierto (mismo monto, fecha cerca del vencimiento, RUT, nombre o folio en la glosa) o varias facturas de una contraparte que suman el monto.',
    query: esquemaFiltroSugerencias,
    respuesta: R.SugerenciasConciliacion,
  },
  'POST /bancos/movimientos/:id/conciliar': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Conciliar con documentos o con un pago',
    descripcion:
      '`{ tipo: "documentos", asignaciones }` crea el cobro (abono) o pago (cargo) por el monto del movimiento en su cuenta, repartido entre los documentos; `{ tipo: "pago", pagoId }` enlaza uno ya registrado por el mismo monto. Exige `finanzas:sensible`, como registrar un pago.',
    cuerpo: esquemaConciliar,
    respuesta: R.MovimientoBancario,
    errores: {
      400: 'ASIGNADO_EXCEDE',
      404: 'PAGO_NO_EXISTE',
      409: 'MOVIMIENTO_NO_PENDIENTE, PAGO_DISTINTO, PAGO_OTRA_CUENTA, PAGO_YA_CONCILIADO, MONTO_EXCEDE_SALDO',
    },
  },
  'POST /bancos/movimientos/:id/clasificar': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Clasificar un movimiento sin documento',
    descripcion:
      '`gasto` (sólo cargos) crea un gasto sin DTE en la cuenta; `traspaso` crea un traspaso con la otra cuenta (y concilia también el movimiento espejo de esa cuenta, si llegó); `ignorar` lo deja fuera. `recordar: true` guarda una regla con la glosa sin números.',
    cuerpo: esquemaClasificar,
    respuesta: R.MovimientoBancario,
    errores: {
      400: 'ABONO_NO_ES_GASTO, MISMA_CUENTA',
      404: 'CUENTA_NO_EXISTE',
      409: 'MOVIMIENTO_NO_PENDIENTE',
    },
  },
  'POST /bancos/movimientos/:id/deshacer': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Deshacer una conciliación',
    descripcion:
      'Vuelve a pendiente. Si la conciliación creó el pago, lo anula; si creó el gasto o el traspaso, lo borra. Un pago enlazado que ya existía queda como estaba.',
    respuesta: R.MovimientoBancario,
  },
  'POST /bancos/reglas/aplicar': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Aplicar las reglas aprendidas',
    descripcion: 'Clasifica los movimientos pendientes cuya glosa calza con una regla.',
    cuerpo: esquemaAplicarReglas,
    respuesta: R.ResultadoReglas,
  },
  'GET /bancos/reglas': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Reglas aprendidas',
    query: esquemaFiltroCartolas,
    respuesta: z.array(R.ReglaConciliacion),
  },
  'DELETE /bancos/reglas/:id': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Borrar una regla',
    respuesta: 'vacia',
  },
  'GET /bancos/cuadratura': {
    etiqueta: 'Bancos y conciliación',
    resumen: 'Saldo de la aplicación frente al del banco',
    descripcion:
      'El saldo de la cuenta según lo registrado y el último saldo que informó el banco (en la cartola más reciente o en el último movimiento con saldo), con los pendientes.',
    query: esquemaCuadratura,
    respuesta: R.CuadraturaCuenta,
    errores: { 404: 'CUENTA_NO_EXISTE' },
  },
  'GET /contabilidad/cuentas': {
    etiqueta: 'Contabilidad',
    resumen: 'Plan de cuentas',
    descripcion:
      'Ordenado por código, con el nivel y cuántas líneas de asientos vigentes tiene cada cuenta.',
    query: esquemaEmisorContable,
    respuesta: z.array(R.CuentaPlan),
  },
  'GET /contabilidad/clasificador': {
    etiqueta: 'Contabilidad',
    resumen: 'Clasificador SII de cuentas',
    descripcion:
      'Códigos del clasificador de las DJ 1847 y 1926 (secciones I y II) y códigos de concepto de las cuentas de resultado. La empresa no los cambia: elige a cuál asocia cada cuenta.',
    respuesta: R.ClasificadorSii,
  },
  'GET /contabilidad/cuentas/version': {
    etiqueta: 'Contabilidad',
    resumen: 'Versión del plan global',
    descripcion:
      'La versión del plan base que tiene aplicada la empresa (null si nunca creó el plan), la vigente, qué traen las versiones pendientes, cuántas cuentas se agregarían o corregirían y las cuentas del plan global que chocan con una cuenta propia.',
    query: esquemaEmisorContable,
    respuesta: R.VersionPlanCuentas,
  },
  'POST /contabilidad/cuentas/plan-base': {
    etiqueta: 'Contabilidad',
    resumen: 'Crear o actualizar el plan base',
    descripcion:
      'Crea el plan base para pymes o lo lleva a la versión vigente del plan global: agrega las cuentas que falten, corrige el código SII, el concepto y el nombre oficial de las que vienen del plan base, y asigna la cuenta de cada categoría sugerida de gasto. No cambia nombres visibles, subcuentas propias ni asientos; las cuentas que chocan con una propia se informan en `conflictos`.',
    cuerpo: esquemaEmisorContable,
    respuesta: R.ResultadoPlanBase,
  },
  'POST /contabilidad/cuentas': {
    etiqueta: 'Contabilidad',
    resumen: 'Agregar una cuenta',
    descripcion:
      'Con `codigo`, la cuenta madre debe existir y ser de la misma clase. Con `madre` (modo simple), el código es el siguiente libre bajo esa cuenta y la clase es la suya. Sin código SII hereda el de su madre. Si la madre recibía asientos y no tiene ninguno, pasa a título.',
    cuerpo: esquemaCuentaContable,
    respuesta: R.CuentaContable,
    errores: {
      400: 'CUENTA_MADRE_INVALIDA, CODIGO_SII_INVALIDO',
      409: 'CODIGO_REPETIDO, CUENTA_MADRE_CON_MOVIMIENTOS',
    },
  },
  'PATCH /contabilidad/cuentas/:id': {
    etiqueta: 'Contabilidad',
    resumen: 'Editar una cuenta',
    descripcion:
      'Nombre visible, imputable, activa y, en las cuentas propias, los códigos SII. Una cuenta de sistema no se desactiva ni pasa a título; una del plan base no cambia su código SII.',
    cuerpo: esquemaEdicionCuentaContable,
    respuesta: R.CuentaContable,
    errores: {
      400: 'CODIGO_SII_INVALIDO',
      409: 'CUENTA_DE_SISTEMA, CUENTA_CON_MOVIMIENTOS, CODIGO_SII_BLOQUEADO',
    },
  },
  'GET /contabilidad/config': {
    etiqueta: 'Contabilidad',
    resumen: 'Configuración contable',
    descripcion:
      'Régimen tributario de la empresa, versión del plan global aplicada y si le toca la DJ 1847 (sólo el semi integrado, Res. Ex. 123/2020).',
    query: esquemaEmisorContable,
    respuesta: R.ConfigContable,
  },
  'PUT /contabilidad/config': {
    etiqueta: 'Contabilidad',
    resumen: 'Indicar el régimen tributario',
    cuerpo: esquemaConfigContable,
    respuesta: R.ConfigContable,
  },
  'GET /contabilidad/proveedores': {
    etiqueta: 'Contabilidad',
    resumen: 'Cuenta de cada proveedor',
    descripcion:
      'Proveedores con compras recibidas y la cuenta que se usa cuando una compra suya no tiene categoría de gasto (sin cuenta, «Compras»).',
    query: esquemaEmisorContable,
    respuesta: z.array(R.ProveedorContable),
  },
  'PUT /contabilidad/proveedores': {
    etiqueta: 'Contabilidad',
    resumen: 'Asignar la cuenta de un proveedor',
    cuerpo: esquemaCuentaProveedor,
    respuesta: z.object({ rut: z.string(), cuenta: R.ProveedorContable.shape.cuenta }),
    errores: { 400: 'CUENTA_NO_IMPUTABLE' },
  },
  'GET /contabilidad/categorias': {
    etiqueta: 'Contabilidad',
    resumen: 'Cuenta de cada categoría de gasto',
    descripcion:
      'Las categorías usadas en gastos sin DTE y recibidos, y las ya asignadas; sin cuenta van a «Otros gastos».',
    query: esquemaEmisorContable,
    respuesta: z.array(R.CategoriaContable),
  },
  'PUT /contabilidad/categorias': {
    etiqueta: 'Contabilidad',
    resumen: 'Asignar la cuenta de una categoría',
    cuerpo: esquemaCategoriaContable,
    respuesta: z.object({ categoria: z.string(), cuenta: R.CategoriaContable.shape.cuenta }),
    errores: { 400: 'CUENTA_NO_IMPUTABLE' },
  },
  'GET /contabilidad/asientos': {
    etiqueta: 'Contabilidad',
    resumen: 'Asientos (libro diario)',
    query: esquemaFiltroAsientos.merge(esquemaPaginacion),
    respuesta: R.pagina(R.Asiento, 'PaginaAsientos'),
  },
  'POST /contabilidad/contabilizar': {
    etiqueta: 'Contabilidad',
    resumen: 'Contabilizar un periodo',
    descripcion:
      'Genera los asientos automáticos de ventas, compras, cobros, pagos, gastos sin DTE y traspasos del periodo (hasta un año). Idempotente: rehace un asiento si su origen cambió y lo anula si el origen ya no cuenta. No toca los manuales.',
    cuerpo: esquemaContabilizar,
    respuesta: R.ResultadoContabilizar,
    errores: { 409: 'PLAN_FALTA | PERIODO_CERRADO' },
  },
  'GET /contabilidad/cierres': {
    etiqueta: 'Contabilidad',
    resumen: 'Cierres de periodo',
    descripcion:
      'Hasta qué fecha está cerrada la contabilidad, los cierres hechos y los años con asiento de cierre. Lo cerrado no se contabiliza, no recibe asientos manuales y no se anula.',
    query: esquemaEmisorContable,
    respuesta: R.CierresContables,
  },
  'POST /contabilidad/cierres': {
    etiqueta: 'Contabilidad',
    resumen: 'Cerrar el periodo hasta una fecha',
    descripcion:
      'Contabiliza lo pendiente desde el último cierre (o desde el 1 de enero de ese año) y cierra hasta la fecha. Si algo no se pudo contabilizar, no cierra y lo detalla.',
    cuerpo: esquemaCerrarPeriodo,
    respuesta: R.ResultadoCierrePeriodo,
    errores: { 400: 'FECHA_FUTURA', 409: 'PERIODO_CERRADO | CONTABILIZAR_ERRORES' },
  },
  'POST /contabilidad/cierres/reabrir': {
    etiqueta: 'Contabilidad',
    resumen: 'Reabrir el último cierre',
    descripcion:
      'Borra el último cierre. Si era un cierre anual, anula su asiento de cierre y la apertura del año siguiente.',
    cuerpo: esquemaEmisorContable,
    respuesta: R.ResultadoReabrirPeriodo,
    errores: { 409: 'SIN_CIERRE' },
  },
  'POST /contabilidad/cierres/anual': {
    etiqueta: 'Contabilidad',
    resumen: 'Cierre anual',
    descripcion:
      'Contabiliza el año, lleva ingresos y gastos a «Resultado del ejercicio» con un asiento al 31 de diciembre, crea la apertura del año siguiente con los saldos de balance y cierra el periodo. Si al plan le falta la cuenta de resultado, la agrega.',
    cuerpo: esquemaCierreAnual,
    respuesta: R.ResultadoCierreAnual,
    errores: {
      400: 'FECHA_FUTURA',
      409: 'PERIODO_CERRADO | CIERRE_EXISTE | CONTABILIZAR_ERRORES | PLAN_FALTA',
    },
  },
  'POST /contabilidad/asientos': {
    etiqueta: 'Contabilidad',
    resumen: 'Asiento manual',
    descripcion:
      'Para el contador: cuadrado, con al menos dos líneas en cuentas imputables y activas.',
    cuerpo: esquemaAsientoManual,
    respuesta: R.Asiento,
    errores: { 400: 'ASIENTO_DESCUADRADO, CUENTA_NO_IMPUTABLE' },
  },
  'POST /contabilidad/asientos/:id/anular': {
    etiqueta: 'Contabilidad',
    resumen: 'Anular un asiento manual',
    descripcion: 'Los automáticos se corrigen en su origen y se vuelve a contabilizar.',
    cuerpo: esquemaAnulacionAsiento,
    respuesta: z.object({ id: z.string().uuid(), anuladoEn: z.string() }),
    errores: { 409: 'ASIENTO_AUTOMATICO, ASIENTO_ANULADO' },
  },
  'GET /contabilidad/libro-diario': {
    etiqueta: 'Contabilidad',
    resumen: 'Libro diario',
    descripcion: 'Los asientos vigentes del periodo en orden (hasta 5.000), con sus totales.',
    query: esquemaPeriodoContable.innerType(),
    respuesta: R.LibroDiario,
  },
  'GET /contabilidad/libro-mayor': {
    etiqueta: 'Contabilidad',
    resumen: 'Libro mayor',
    descripcion:
      'Por cuenta: saldo anterior, cada movimiento con el saldo acumulado (en el sentido natural de la cuenta) y saldo final. Sin `cuentaId`, todas las que tienen movimientos o saldo.',
    query: esquemaMayor.innerType(),
    respuesta: R.LibroMayor,
  },
  'GET /contabilidad/balance': {
    etiqueta: 'Contabilidad',
    resumen: 'Balance de 8 columnas',
    descripcion:
      'Sumas, saldos, inventario y resultados de las cuentas con movimientos en el periodo, con la utilidad o pérdida del ejercicio que cuadra cada pareja. Para el balance del año, use desde el 1 de enero.',
    query: esquemaPeriodoContable.innerType(),
    respuesta: R.BalanceOchoColumnas,
  },
  'GET /contabilidad/estado-resultados': {
    etiqueta: 'Contabilidad',
    resumen: 'Estado de resultados',
    descripcion:
      'Ingresos y costos y gastos del periodo, agrupados por el título de dos niveles de su código.',
    query: esquemaPeriodoContable.innerType(),
    respuesta: R.EstadoResultados,
  },
  'GET /contabilidad/informes/exportar': {
    etiqueta: 'Contabilidad',
    resumen: 'Exportar un informe a Excel',
    descripcion: '`informe=diario|mayor|balance|resultados`.',
    query: esquemaExportarInforme.innerType(),
    respuesta: 'csv',
  },
  'GET /contabilidad/dj1847': {
    etiqueta: 'Contabilidad',
    resumen: 'Reporte de la DJ 1847',
    descripcion:
      'Balance de 8 columnas del año comercial `anio` con el código del clasificador SII y el concepto de cada cuenta, el total por código SII y las cuentas con movimientos a las que les falta algo para declararse. La declaración la presenta la empresa en el SII.',
    query: esquemaDj1847,
    respuesta: R.ReporteDj1847,
  },
  'GET /contabilidad/dj1847/exportar': {
    etiqueta: 'Contabilidad',
    resumen: 'Exportar el reporte de la DJ 1847 a Excel',
    query: esquemaDj1847,
    respuesta: 'csv',
  },
  'GET /flujo/real': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Flujo de caja real por mes',
    descripcion:
      'Lo cobrado, pagado a proveedores y gastado sin DTE en los últimos `meses` (12 por omisión), sin los pagos anulados.',
    query: esquemaReal,
    respuesta: R.FlujoReal,
  },
  'GET /flujo/proyeccion': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Proyección de caja por semana',
    descripcion:
      'Parte del saldo de las cuentas activas; suma lo que vence por cobrar y resta lo que vence por pagar, el F29 del mes anterior (si aún no vence) y del mes en curso (con lo registrado hasta hoy) y los gastos recurrentes. Lo vencido cae en la primera semana.',
    query: esquemaProyeccion,
    respuesta: R.ProyeccionCaja,
  },
  'GET /flujo/resumen': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Esto tienes',
    descripcion:
      'Por cobrar, por pagar, saldo en cuentas, IVA del mes y resultado aproximado del mes y del año (ventas netas menos compras netas y gastos sin DTE; sin costo de ventas).',
    query: esquemaResumen,
    respuesta: R.ResumenFinanzas,
  },
  'GET /flujo/exportar-contador': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Exportación para el contador',
    descripcion:
      'Excel con los cobros, pagos y gastos sin DTE del mes, y lo abierto por cobrar y por pagar a hoy.',
    query: esquemaExportarContador,
    respuesta: 'csv',
  },
  'GET /pagos/antiguedad': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Antigüedad de saldos',
    descripcion:
      'Lo abierto por cobrar o por pagar, por contraparte, en tramos por días vencidos: por vencer, 0-30, 31-60, 61-90 y más de 90. Ordenado por lo más vencido.',
    query: esquemaAntiguedad,
    respuesta: R.Antiguedad,
  },
  'GET /pagos/estado-cuenta': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Estado de cuenta de un cliente o proveedor',
    descripcion: 'Documentos con saldo, últimos pagos, tramos y los correos a los que se enviaría.',
    query: esquemaEstadoCuenta,
    respuesta: R.EstadoCuenta,
    errores: { 404: 'EMPRESA_NO_EXISTE' },
  },
  'POST /pagos/estado-cuenta/enviar': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Enviar el estado de cuenta por correo',
    descripcion:
      'Encola un correo al cliente con lo que tiene abierto. Sin `para`, a sus correos DTE activos o, sin ellos, a sus contactos. Queda en el registro de cambios de la empresa.',
    cuerpo: esquemaEnviarEstadoCuenta,
    respuesta: R.EstadoCuentaEncolado,
    errores: { 400: 'SIN_CORREO', 404: 'EMPRESA_NO_EXISTE' },
  },
  'POST /pagos/recordatorios': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Recordatorios de cobro en lote',
    descripcion:
      'Un correo por cliente con algo vencido (o por los `empresaIds` indicados), con la plantilla del emisor. `simular: true` (por omisión) sólo los arma para revisarlos; `false` los encola. Los clientes sin correo quedan con su motivo.',
    cuerpo: esquemaRecordatorios,
    respuesta: R.ResultadoRecordatorios,
  },
  'POST /pagos': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Registrar un cobro o un pago',
    descripcion:
      'Un cobro se reparte entre documentos emitidos (`dteId`), un pago entre recibidos (`recibidoId`), todos de la misma contraparte. Lo asignado no supera el monto del pago ni el saldo de cada documento; puede quedar una parte sin asignar (anticipo).',
    cuerpo: esquemaPago,
    respuesta: R.Pago,
    errores: {
      400: 'CONTRAPARTE_DISTINTA, DOCUMENTO_DEL_OTRO_SENTIDO, CUENTA_INACTIVA',
      404: 'DOCUMENTO_NO_EXISTE',
      409: 'MONTO_EXCEDE_SALDO',
    },
  },
  'POST /pagos/marcar-pagadas': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Marcar documentos como pagados',
    descripcion: 'Un pago por documento, por su saldo completo. Los que no tienen saldo se omiten.',
    cuerpo: esquemaMarcarPagadas,
    respuesta: R.ResultadoMarcarPagadas,
  },
  'POST /pagos/:id/anular': {
    etiqueta: 'Cobros y pagos',
    resumen: 'Anular un cobro o un pago',
    descripcion: 'El pago deja de contar en saldos y cuentas; queda en el historial con su motivo.',
    cuerpo: esquemaAnulacionPago,
    respuesta: R.Pago,
    errores: { 409: 'PAGO_ANULADO' },
  },
  'PATCH /recibidos/:id/vencimiento': {
    etiqueta: 'Recibidos',
    resumen: 'Vencimiento y categoría de gasto',
    descripcion:
      'Cuándo se paga al proveedor (sin esto, se cuenta desde la emisión) y cómo se clasifica el egreso. `null` lo quita.',
    cuerpo: esquemaVencimientoRecibido,
    respuesta: R.RecibidoDetalle,
  },
  'GET /auditoria': {
    etiqueta: 'Auditoría',
    resumen: 'Registro de cambios (auditoría)',
    descripcion:
      'Cambios de catálogo y configuración con quién los hizo, del más reciente al más antiguo. La tabla no guarda el emisor: es de toda la instalación. `campos` son los de primer nivel que cambiaron.',
    query: esquemaFiltroAuditoria.merge(esquemaPaginacion),
    respuesta: R.pagina(R.RegistroAuditoria, 'PaginaAuditoria'),
  },
  'GET /auditoria/tablas': {
    etiqueta: 'Auditoría',
    resumen: 'Tablas con registros de auditoría',
    respuesta: z.array(z.string()),
  },
  'GET /reportes/panel': {
    etiqueta: 'Reportes',
    resumen: 'Panel de ventas del año',
    descripcion:
      'Ventas por mes con el mismo mes del año anterior, totales del año frente al mismo tramo del anterior (en el año en curso, de enero a hoy), clientes y productos que más venden, documentos propios por estado, pendientes en el SII y recibidos con plazo de reclamo vigente. Cuentan las facturas, boletas, notas y documentos de exportación de producción que valen (no borradores, descartados, rechazados ni anulados); las notas de crédito restan. Lo emitido sin XML cuenta por cliente, no por producto. Sin `anio`, el año en curso. Con `periodo` (`AAAA-MM` o `AAAA-T1`…`AAAA-T4`), totales, clientes, productos y margen son de ese mes o trimestre frente al mismo del año anterior. `margen`: venta neta de las líneas con productos que llevan inventario menos su costo según el kardex.',
    query: esquemaConsultaReporte,
    respuesta: R.PanelVentas,
  },
  'GET /reportes/clientes/:id': {
    etiqueta: 'Reportes',
    resumen: 'Ficha de un cliente',
    descripcion:
      'Sus ventas por año y por mes (el año pedido junto al anterior), productos que compra, últimos documentos y facturas a crédito que vencen desde hoy. Incluye lo emitido a su RUT sin receptor enlazado y lo emitido sin XML. El sistema aún no registra pagos: «por vencer» no dice si están pagadas.',
    query: esquemaConsultaReporte.pick({ anio: true }),
    respuesta: R.FichaCliente,
  },
  'GET /reportes/productos/:id': {
    etiqueta: 'Reportes',
    resumen: 'Ficha de un producto',
    descripcion:
      'Ventas por año y por mes (cantidad, neto y precio promedio, con el año anterior al lado), clientes que lo compran e historial de precios del catálogo. El neto es el de las líneas, sin el descuento global del documento.',
    query: esquemaConsultaReporte.pick({ anio: true }),
    respuesta: R.FichaProducto,
  },
};
