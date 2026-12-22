import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { Cotizacion, Dte, PrismaClient } from '@emite-dte/database';
import type { Cifrador } from '../comun/cifrado';

/** Eventos a los que se puede suscribir un webhook (docs/05). */
export const EVENTOS_WEBHOOK = [
  'dte.emitido',
  'dte.enviado_sii',
  'dte.aceptado',
  'dte.rechazado',
  'dte.correo_enviado',
  'cotizacion.facturada',
] as const;
export type EventoWebhook = (typeof EVENTOS_WEBHOOK)[number];
/** Evento de prueba: se envía sólo a pedido («Probar») y no requiere suscripción. */
export const EVENTO_PRUEBA = 'webhook.prueba';

/** Espera antes de cada reintento (tras el 1.º, 2.º… intento fallido): unas 28 horas en total. */
export const ESPERAS_REINTENTO_S = [30, 120, 600, 1800, 3600, 7200, 14400, 28800, 43200];
export const MAX_INTENTOS = ESPERAS_REINTENTO_S.length + 1;
const TIMEOUT_MS = 10_000;
/** Una entrega tomada por un proceso no la toma otro durante este plazo. */
const ARRIENDO_MS = 2 * 60 * 1000;

// --- Firma: Standard Webhooks (https://www.standardwebhooks.com), HMAC-SHA256 ---

/** `whsec_` + 32 bytes aleatorios en base64. La llave HMAC son esos bytes. */
export function nuevoSecreto(): string {
  return `whsec_${randomBytes(32).toString('base64')}`;
}

/** Firma `v1,<base64>` de `id.timestamp.cuerpo` (header `webhook-signature`). */
export function firmar(secreto: string, id: string, timestamp: number, cuerpo: string): string {
  const llave = Buffer.from(secreto.replace(/^whsec_/, ''), 'base64');
  const firma = createHmac('sha256', llave).update(`${id}.${timestamp}.${cuerpo}`).digest('base64');
  return `v1,${firma}`;
}

/**
 * Verificación del lado del receptor (referencia para conectores y pruebas): alguna firma `v1`
 * del header coincide y el timestamp está dentro de la tolerancia.
 */
export function verificarFirma(
  secreto: string,
  headers: { id: string; timestamp: string; firma: string },
  cuerpo: string,
  toleranciaS = 300,
  ahora = Date.now(),
): boolean {
  const ts = Number(headers.timestamp);
  if (!Number.isInteger(ts) || Math.abs(ahora / 1000 - ts) > toleranciaS) return false;
  const esperada = Buffer.from(firmar(secreto, headers.id, ts, cuerpo));
  return headers.firma.split(' ').some((f) => {
    const recibida = Buffer.from(f);
    return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
  });
}

// --- Creación de entregas ---

/** Los datos del documento en el momento del evento; quedan fijos en la entrega. */
function resumenDte(dte: Dte) {
  const receptor = dte.receptorSnapshot as { rut?: string; razonSocial?: string };
  return {
    id: dte.id,
    tipoDte: dte.tipoDte,
    folio: dte.folio,
    fechaEmision: dte.fechaEmision.toISOString().slice(0, 10),
    estado: dte.estado,
    estadoSii: dte.estadoSii,
    estadoSiiDetalle: dte.estadoSiiDetalle,
    trackId: dte.trackId,
    montoNeto: Number(dte.montoNeto),
    montoExento: Number(dte.montoExento),
    iva: Number(dte.iva),
    montoTotal: Number(dte.montoTotal),
    receptor: { rut: receptor.rut ?? null, razonSocial: receptor.razonSocial ?? null },
    links: {
      api: `/api/v1/dtes/${dte.id}`,
      xml: `/api/v1/dtes/${dte.id}/xml`,
      pdf: `/api/v1/dtes/${dte.id}/pdf`,
    },
  };
}

function resumenCotizacion(c: Cotizacion) {
  return {
    id: c.id,
    numero: c.numero,
    numeroExterno: c.numeroExterno,
    origen: c.origen,
    origenNombre: c.origenNombre,
    idExterno: c.idExterno,
    estado: c.estado,
    ordenCompra: c.ocNumero
      ? { numero: c.ocNumero, fecha: c.ocFecha ? c.ocFecha.toISOString().slice(0, 10) : null }
      : null,
    links: { api: `/api/v1/cotizaciones/${c.id}` },
  };
}

/** Crea una entrega por webhook activo suscrito al evento y las encola. */
export class Notificador {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly encolar: (entregaId: string) => Promise<unknown>,
  ) {}

  /** Evento de un DTE. Los datos del documento se toman en este momento y quedan fijos. */
  async dte(
    dteId: string,
    evento: EventoWebhook,
    extra: Record<string, unknown> = {},
  ): Promise<string[]> {
    const dte = await this.prisma.dte.findUniqueOrThrow({
      where: { id: dteId },
      include: { emisor: { select: { id: true, rut: true } }, cotizacion: true },
    });
    if (dte.origen !== 'propio') return [];
    const webhooks = await this.prisma.webhook.findMany({
      where: { emisorId: dte.emisorId, activo: true, eventos: { has: evento } },
      select: { id: true },
    });
    if (webhooks.length === 0) return [];
    const datos = {
      dte: resumenDte(dte),
      // Con qué cotización se relaciona, para que un CRM encuentre la suya (`idExterno`).
      cotizacion: dte.cotizacion ? resumenCotizacion(dte.cotizacion) : null,
      ...extra,
    };
    const ids: string[] = [];
    for (const w of webhooks) {
      ids.push(await this.crearEntrega(w.id, evento, dte.ambiente, dte.emisor, datos, dte.id));
    }
    for (const id of ids) await this.encolar(id);
    return ids;
  }

  /**
   * Evento de una cotización (`cotizacion.facturada`): se creó un borrador de DTE desde ella.
   * Permite al CRM saber que está en facturación antes de que exista un folio.
   */
  async cotizacion(cotizacionId: string, evento: EventoWebhook, dteId: string): Promise<string[]> {
    const cotizacion = await this.prisma.cotizacion.findUniqueOrThrow({
      where: { id: cotizacionId },
      include: { emisor: { select: { id: true, rut: true, ambiente: true } } },
    });
    const webhooks = await this.prisma.webhook.findMany({
      where: { emisorId: cotizacion.emisorId, activo: true, eventos: { has: evento } },
      select: { id: true },
    });
    if (webhooks.length === 0) return [];
    const dte = await this.prisma.dte.findUniqueOrThrow({ where: { id: dteId } });
    const datos = { cotizacion: resumenCotizacion(cotizacion), dte: resumenDte(dte) };
    const ids: string[] = [];
    for (const w of webhooks) {
      ids.push(
        await this.crearEntrega(
          w.id,
          evento,
          cotizacion.emisor.ambiente,
          cotizacion.emisor,
          datos,
          dteId,
        ),
      );
    }
    for (const id of ids) await this.encolar(id);
    return ids;
  }

  /** Evento `webhook.prueba` para un webhook, aunque no esté suscrito a nada. */
  async prueba(webhookId: string): Promise<string> {
    const w = await this.prisma.webhook.findUniqueOrThrow({
      where: { id: webhookId },
      include: { emisor: { select: { id: true, rut: true, ambiente: true } } },
    });
    const id = await this.crearEntrega(w.id, EVENTO_PRUEBA, w.emisor.ambiente, w.emisor, {
      mensaje: 'Entrega de prueba desde Emite DTE',
    });
    await this.encolar(id);
    return id;
  }

  private async crearEntrega(
    webhookId: string,
    evento: string,
    ambiente: string,
    emisor: { id: string; rut: string },
    datos: Record<string, unknown>,
    dteId?: string,
  ): Promise<string> {
    const id = randomUUID();
    const cuerpo = JSON.stringify({
      id,
      tipo: evento,
      creadoEn: new Date().toISOString(),
      ambiente,
      emisor: { id: emisor.id, rut: emisor.rut },
      datos,
    });
    await this.prisma.webhookEntrega.create({
      data: { id, webhookId, evento, dteId, cuerpo },
    });
    return id;
  }
}

// --- Entrega ---

export type ResultadoEntrega =
  | { estado: 'entregada' }
  | { estado: 'reintentar'; segundos: number }
  | { estado: 'fallida' }
  /** Otro proceso la tiene, ya se entregó o todavía no corresponde. */
  | { estado: 'omitida' };

/**
 * Hace un intento de entrega: POST con el cuerpo fijo y los headers `webhook-id`,
 * `webhook-timestamp` y `webhook-signature`. 2xx es éxito; otra respuesta, una redirección, un
 * error de red o 10 s sin respuesta es un fallo que se reprograma hasta MAX_INTENTOS.
 */
export async function entregar(
  prisma: PrismaClient,
  cifrador: Cifrador,
  entregaId: string,
  http: typeof fetch = fetch,
  resolver: Resolver = resolverDns,
): Promise<ResultadoEntrega> {
  const ahora = new Date();
  // Tomarla con un arriendo: el barrido y la cola pueden traer la misma entrega dos veces. La
  // holgura cubre un trabajo que la cola inicia un poco antes de `proximoIntentoEn`.
  const tomada = await prisma.webhookEntrega.updateMany({
    where: {
      id: entregaId,
      estado: 'pendiente',
      proximoIntentoEn: { lte: new Date(ahora.getTime() + 5000) },
    },
    data: { proximoIntentoEn: new Date(ahora.getTime() + ARRIENDO_MS) },
  });
  if (tomada.count === 0) return { estado: 'omitida' };
  const entrega = await prisma.webhookEntrega.findUniqueOrThrow({
    where: { id: entregaId },
    include: { webhook: true },
  });
  const intentos = entrega.intentos + 1;

  if (!entrega.webhook.activo) {
    await prisma.webhookEntrega.update({
      where: { id: entregaId },
      data: { estado: 'fallida', ultimoError: 'El webhook está desactivado' },
    });
    return { estado: 'fallida' };
  }

  const secreto = cifrador.descifrarTexto(entrega.webhook.secretoCifrado);
  const timestamp = Math.floor(Date.now() / 1000);
  let status: number | null = null;
  let respuesta: string | null = null;
  let error: string;
  try {
    const bloqueo = await destinoBloqueado(entrega.webhook.url, resolver);
    if (bloqueo) throw new Error(bloqueo);
    const r = await http(entrega.webhook.url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        'user-agent': 'EmiteDTE-Webhooks/1',
        'webhook-id': entrega.id,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': firmar(secreto, entrega.id, timestamp, entrega.cuerpo),
      },
      body: entrega.cuerpo,
    });
    status = r.status;
    // El cuerpo de una respuesta fallida no se guarda: no sirve para leer servicios ajenos.
    respuesta = r.ok ? await leerInicio(r, 1000) : null;
    if (r.ok) {
      await prisma.webhookEntrega.update({
        where: { id: entregaId },
        data: {
          estado: 'entregada',
          intentos,
          ultimoStatus: status,
          ultimaRespuesta: respuesta,
          ultimoError: null,
          entregadaEn: new Date(),
        },
      });
      return { estado: 'entregada' };
    }
    error =
      r.status >= 300 && r.status < 400
        ? `Redirección ${r.status} (no se sigue)`
        : `HTTP ${r.status}`;
  } catch (e) {
    const causa = e instanceof Error && e.cause instanceof Error ? `: ${e.cause.message}` : '';
    error =
      e instanceof Error
        ? `${e.name === 'TimeoutError' ? 'Sin respuesta en 10 s' : e.message}${causa}`
        : String(e);
  }

  const final = intentos >= MAX_INTENTOS;
  const segundos = ESPERAS_REINTENTO_S[intentos - 1] ?? 0;
  await prisma.webhookEntrega.update({
    where: { id: entregaId },
    data: {
      estado: final ? 'fallida' : 'pendiente',
      intentos,
      ultimoStatus: status,
      ultimaRespuesta: respuesta,
      ultimoError: error.slice(0, 1000),
      proximoIntentoEn: final ? ahora : new Date(Date.now() + segundos * 1000),
    },
  });
  return final ? { estado: 'fallida' } : { estado: 'reintentar', segundos };
}

/**
 * Primeros `limite` bytes de la respuesta, sin bajar el resto: un destino que responde algo enorme
 * no llena la memoria del worker.
 */
export async function leerInicio(r: Response, limite: number): Promise<string> {
  if (!r.body) return '';
  const lector = r.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < limite) {
      const { done, value } = await lector.read();
      if (done) break;
      partes.push(value);
      total += value.byteLength;
    }
  } catch {
    // cuerpo cortado o plazo vencido: sirve lo que llegó
  } finally {
    void lector.cancel().catch(() => undefined);
  }
  return Buffer.concat(partes).subarray(0, limite).toString('utf8');
}

/**
 * Entregas pendientes cuyo trabajo de cola se perdió (vencidas hace más de un minuto): el worker
 * las vuelve a encolar en su barrido periódico.
 */
export async function entregasAtrasadas(prisma: PrismaClient, limite = 100): Promise<string[]> {
  const filas = await prisma.webhookEntrega.findMany({
    where: { estado: 'pendiente', proximoIntentoEn: { lt: new Date(Date.now() - 60_000) } },
    select: { id: true },
    orderBy: { proximoIntentoEn: 'asc' },
    take: limite,
  });
  return filas.map((f) => f.id);
}

// --- Destino: nada de red interna salvo lo permitido ---

export type Resolver = (host: string) => Promise<string[]>;

const resolverDns: Resolver = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((d) => d.address);

/** Rangos que un webhook no puede alcanzar: loopback, red privada, enlace local (metadatos), etc. */
const INTERNAS = new BlockList();
for (const [red, prefijo] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  INTERNAS.addSubnet(red, prefijo, 'ipv4');
}
for (const [red, prefijo] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  INTERNAS.addSubnet(red, prefijo, 'ipv6');
}

export function esDireccionInterna(ip: string): boolean {
  const mapeada = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapeada) return esDireccionInterna(mapeada);
  const familia = isIP(ip);
  if (familia === 0) return true;
  return INTERNAS.check(ip, familia === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Hosts internos permitidos: el del conector (`CONECTOR_URL`, `CONECTOR_ALIAS`) y los de
 * `WEBHOOK_HOSTS_INTERNOS` (separados por coma), para webhooks que van por la red de Docker.
 */
export function hostsInternosPermitidos(env: NodeJS.ProcessEnv = process.env): string[] {
  const hosts = (env.WEBHOOK_HOSTS_INTERNOS ?? '').split(',');
  if (env.CONECTOR_URL) {
    try {
      hosts.push(new URL(env.CONECTOR_URL).hostname);
    } catch {
      // URL inválida: la config la rechaza al arrancar la API.
    }
  }
  if (env.CONECTOR_ALIAS) hosts.push(env.CONECTOR_ALIAS);
  return hosts.map((h) => h.trim().toLowerCase()).filter(Boolean);
}

/** Motivo para no entregar a esa URL, o null si se puede. */
export async function destinoBloqueado(
  url: string,
  resolver: Resolver,
  permitidos: string[] = hostsInternosPermitidos(),
): Promise<string | null> {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return 'URL inválida';
  }
  if (permitidos.includes(host)) return null;
  let direcciones: string[];
  try {
    direcciones = isIP(host) ? [host] : await resolver(host);
  } catch {
    return `No se pudo resolver ${host}`;
  }
  if (!direcciones.length || direcciones.some(esDireccionInterna)) {
    return `Destino en red interna no permitido (${host}); agréguelo a WEBHOOK_HOSTS_INTERNOS si es suyo`;
  }
  return null;
}
