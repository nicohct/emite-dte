import { z } from 'zod';

/** En el .env una variable vacía (`SMTP_HOST=`) equivale a no definida. */
function vacioComoAusente<T extends z.ZodTypeAny>(tipo: T) {
  return z.preprocess((v) => (v === '' ? undefined : v), tipo);
}

const esquema = z.object({
  AMBIENTE: z.enum(['dev', 'certificacion', 'produccion']).default('dev'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url().optional(),
  /** 32 bytes en base64; cifra PFX y CAF en reposo. Obligatoria para cargar certificados o CAF. */
  MASTER_KEY: z.string().optional(),
  /** Clave de operación (Bearer) con todos los permisos, para scripts como cargar-emisor. Opcional. */
  API_KEY_ADMIN: vacioComoAusente(z.string().min(32).optional()),
  /** URL pública (https://facturacion.empresa.cl): origen permitido y cookie Secure. */
  PUBLIC_URL: vacioComoAusente(z.string().url().optional()),
  /** Proxies de confianza para la IP real (Express `trust proxy`): cloudflared, Caddy, la red de Docker. */
  TRUST_PROXY: z.string().default('loopback, linklocal, uniquelocal'),
  GOTENBERG_URL: z.string().url().default('http://localhost:3005'),
  FILES_DIR: z.string().default('./archivos'),
  WEB_DIST: z.string().optional(),
  /**
   * Conector opcional con Fintoc: la clave secreta de la cuenta que cada
   * instalación contrata con Fintoc. Sin ella el conector queda apagado y las cartolas se suben a
   * mano.
   */
  FINTOC_SECRET_KEY: vacioComoAusente(z.string().optional()),
  /** Correo de salida (DTE a los receptores). Sin SMTP_HOST el envío se omite y queda registrado. */
  SMTP_HOST: vacioComoAusente(z.string().optional()),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: vacioComoAusente(z.string().optional()),
  SMTP_PASS: vacioComoAusente(z.string().optional()),
  /** Remitente: la casilla de intercambio del emisor (`dte@empresa.cl`). */
  SMTP_FROM: vacioComoAusente(z.string().email().optional()),
  /**
   * Quién recibe los avisos de operación (respaldo fallido, documentos sin respuesta del SII hace
   * más de 24 horas, pocos folios, CAF y certificado por vencer); varias direcciones separadas por
   * coma. Sin ella, SMTP_FROM.
   */
  AVISO_CORREO: vacioComoAusente(
    z
      .string()
      .transform((v) =>
        v
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().email()))
      .optional(),
  ),
  /**
   * Casilla de intercambio para recibir DTE (IMAP, ADR-018). Sin IMAP_HOST el worker no la lee. La
   * misma casilla que SMTP_FROM: los acuses de recibo salen por SMTP.
   */
  IMAP_HOST: vacioComoAusente(z.string().optional()),
  IMAP_PORT: z.coerce.number().int().positive().default(993),
  IMAP_USER: vacioComoAusente(z.string().optional()),
  IMAP_PASS: vacioComoAusente(z.string().optional()),
  IMAP_CARPETA: vacioComoAusente(z.string().default('INBOX')),
  /** Primera lectura de la casilla desde esta fecha (AAAA-MM-DD); sin ella, los últimos 30 días. */
  IMAP_DESDE: vacioComoAusente(
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  ),
  IMAP_INTERVALO_SEGUNDOS: z.coerce.number().int().min(30).default(300),
  /**
   * API key de SimpleAPI-RUT (ADR-027): giro, actividades y domicilio de un RUT que no está en la
   * base. Sin ella no se consulta a terceros; cada consulta envía el RUT a ese proveedor.
   */
  SIMPLEAPI_RUT_KEY: vacioComoAusente(z.string().min(8).optional()),
  /**
   * API key de Claude para el agente de autocompletado (ADR-027): busca en la web el RUT de una
   * empresa que no está en la base. Sin ella no se busca; cada búsqueda envía el RUT a Anthropic.
   */
  ANTHROPIC_API_KEY: vacioComoAusente(z.string().min(20).optional()),
  /** Sólo con una key de usuario (`sk-ant-usr-…`), que no trae workspace. */
  ANTHROPIC_WORKSPACE_ID: vacioComoAusente(z.string().optional()),
  /**
   * Panel del conector en la red interna (`http://conector:8080`, ADR-031). Con ella aparece la
   * sección «Conector» de Administración, que lo reenvía bajo /api/v1/conector; sin ella no existe.
   */
  CONECTOR_URL: vacioComoAusente(z.string().url().optional()),
  SIMPLEAPI_RUT_URL: z.string().url().default('https://rut.simpleapi.cl'),
  GIT_SHA: z.string().default('unknown'),
  TZ: z.string().default('America/Santiago'),
});

export type Config = z.infer<typeof esquema>;

/** Lee y valida la configuración desde variables de entorno. Falla al arrancar si algo no cuadra. */
export function cargarConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return esquema.parse(env);
}

/** Los montos salen de Prisma como BigInt; JSON no los serializa sin esto. */
export function habilitarBigIntEnJson(): void {
  const proto = BigInt.prototype as unknown as { toJSON?: () => number };
  if (!proto.toJSON)
    proto.toJSON = function (this: bigint) {
      return Number(this);
    };
}
