import PgBoss from 'pg-boss';

/** Nombres de las colas de trabajos (pg-boss, esquema "cola" en PostgreSQL). */
export const COLAS = {
  ENVIAR_SII: 'enviar_sii',
  CONSULTAR_ESTADO: 'consultar_estado',
  GENERAR_PDF: 'generar_pdf',
  ENVIAR_CORREO: 'enviar_correo',
  ENVIAR_COTIZACION: 'enviar_cotizacion',
  ENVIAR_ORDEN_COMPRA: 'enviar_orden_compra',
  ENVIAR_MENSAJE: 'enviar_mensaje',
  ENTREGAR_WEBHOOK: 'entregar_webhook',
  TAREA_SII: 'tarea_sii',
} as const;

export interface TrabajoEnviarSii {
  dteId: string;
}

export interface TrabajoConsultarEstado {
  envioId: string;
}

export interface TrabajoGenerarPdf {
  dteId: string;
}

export interface TrabajoEnviarCorreo {
  dteId: string;
  /** Destinatarios explícitos; si no vienen, el correo DTE del receptor. */
  para?: string[];
  /** true: enviar aunque ya se haya enviado (reenvío manual). */
  forzar?: boolean;
}

export interface TrabajoEnviarCotizacion {
  cotizacionId: string;
  /** Destinatarios explícitos; si no vienen, el correo del contacto o los correos del cliente. */
  para?: string[];
}

export interface TrabajoEnviarOrdenCompra {
  ordenCompraId: string;
  /** Destinatarios explícitos; si no vienen, el correo del contacto o los correos del proveedor. */
  para?: string[];
}

/**
 * Un correo ya armado (estado de cuenta, recordatorio de cobro): el texto se fija al encolarlo, así
 * sale lo mismo que se vio en la vista previa.
 */
export interface TrabajoEnviarMensaje {
  emisorId: string;
  para: string[];
  asunto: string;
  texto: string;
  html: string;
  /** Para el registro del worker: qué lo originó. */
  origen: 'estado_cuenta' | 'recordatorio';
  empresaId?: string;
}

export interface TrabajoTareaSii {
  tareaId: string;
}

export interface TrabajoEntregarWebhook {
  entregaId: string;
}

/** Política de reintentos por cola. El SII falla de forma intermitente: siempre se reintenta. */
export const OPCIONES_ENVIO: PgBoss.SendOptions = {
  retryLimit: 8,
  retryDelay: 60,
  retryBackoff: true,
  expireInSeconds: 300,
};

export const OPCIONES_CONSULTA: PgBoss.SendOptions = {
  retryLimit: 5,
  retryDelay: 30,
  retryBackoff: true,
  expireInSeconds: 120,
};

export const OPCIONES_PDF: PgBoss.SendOptions = {
  retryLimit: 5,
  retryDelay: 30,
  retryBackoff: true,
  expireInSeconds: 120,
};

export const OPCIONES_CORREO: PgBoss.SendOptions = {
  retryLimit: 6,
  retryDelay: 120,
  retryBackoff: true,
  expireInSeconds: 180,
};

/**
 * Los reintentos de un webhook los programa la entrega misma (con su calendario y su registro en
 * `webhook_entregas`); la cola sólo reintenta si el worker cae a mitad de un intento.
 */
export const OPCIONES_WEBHOOK: PgBoss.SendOptions = {
  retryLimit: 2,
  retryDelay: 60,
  expireInSeconds: 60,
};

/**
 * Tareas con el portal del SII (respaldo, casillas): largas y sin reintento automático; la tarea
 * guarda su error y se vuelve a lanzar a mano (ADR-017).
 */
export const OPCIONES_TAREA_SII: PgBoss.SendOptions = {
  retryLimit: 0,
  expireInSeconds: 4 * 3600,
};

export async function crearCola(databaseUrl: string): Promise<PgBoss> {
  const boss = new PgBoss({ connectionString: databaseUrl, schema: 'cola' });
  boss.on('error', (error) =>
    console.error(JSON.stringify({ nivel: 'error', origen: 'cola', msg: String(error) })),
  );
  await boss.start();
  for (const nombre of Object.values(COLAS)) {
    try {
      await boss.createQueue(nombre);
    } catch (error) {
      if (!/already exists|duplicate/i.test(String(error))) throw error;
    }
  }
  return boss;
}
