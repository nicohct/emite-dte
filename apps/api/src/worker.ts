import { obtenerPrisma } from '@emite-dte/database';
import { cifradorDesdeEnv } from './comun/cifrado';
import { COLAS, OPCIONES_WEBHOOK, crearCola, type TrabajoTareaSii } from './comun/cola';
import { CifradorService, ColaService, PrismaService } from './comun/comun.module';
import { ConfigService } from './comun/config.service';
import { cargarConfig, habilitarBigIntEnJson } from './config';
import { FuenteCorreo } from './correo/salida';
import { CorreoService } from './documentos/correo';
import { DocumentosService } from './documentos/documentos.service';
import { EmisoresService } from './emisores/emisores.service';
import { EmpresasService } from './empresas/empresas.service';
import { EnviosService } from './envios/envios.service';
import { barrer, barrerEnvios, barrerVencimientos, registrarTrabajos } from './envios/trabajos';
import { FoliosService } from './folios/folios.service';
import { ImportacionService } from './importacion/importacion.service';
import { ProductosService } from './productos/productos.service';
import { LectorCasilla } from './recepcion/casilla';
import { RecepcionService } from './recepcion/recepcion.service';
import { RegistroService } from './registro/registro.service';
import { SiiService } from './sii/sii.service';
import { TimbrajeService } from './sii/timbraje.service';
import { Notificador } from './webhooks/webhooks.core';

function log(nivel: 'info' | 'error', msg: string, extra: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ nivel, origen: 'worker', msg, ...extra }));
}

/**
 * Proceso worker: cola de trabajos sobre PostgreSQL (pg-boss). Envía los DTE emitidos al SII y
 * consulta su estado hasta un resultado final, con reintentos; ejecuta las tareas con el portal del
 * SII y lee la casilla de intercambio.
 */
async function main(): Promise<void> {
  const config = cargarConfig();
  process.env.TZ = config.TZ;
  habilitarBigIntEnJson();
  if (!config.DATABASE_URL) throw new Error('DATABASE_URL es obligatoria para el worker');

  const prisma = obtenerPrisma();
  const cifrador = cifradorDesdeEnv(config.MASTER_KEY);
  const boss = await crearCola(config.DATABASE_URL);
  const notificador = new Notificador(prisma, (entregaId) =>
    boss.send(COLAS.ENTREGAR_WEBHOOK, { entregaId }, OPCIONES_WEBHOOK),
  );
  const envios = new EnviosService(prisma, cifrador, boss, notificador);
  const documentos = new DocumentosService(prisma, config.GOTENBERG_URL, config.FILES_DIR);
  // Correo de salida: el de Configuración > Correo de salida y, sin él, SMTP_* del .env.
  const salida = new FuenteCorreo(prisma, () => cifrador, {
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    user: config.SMTP_USER,
    pass: config.SMTP_PASS,
    from: config.SMTP_FROM,
  });
  const correo = new CorreoService(prisma, documentos, salida);
  await registrarTrabajos(boss, envios, documentos, correo, notificador, prisma, cifrador);

  // Los servicios de la API que usan las tareas del SII y la recepción, sin levantar Nest.
  const configServicio = new ConfigService();
  const prismaServicio = new PrismaService();
  const emisores = new EmisoresService(prismaServicio, new CifradorService(configServicio));
  const empresas = new EmpresasService(prismaServicio);
  const importacion = new ImportacionService(
    prismaServicio,
    ColaService.conCola(configServicio, boss),
    configServicio,
    emisores,
    empresas,
    new ProductosService(prismaServicio),
  );
  const recepcion = new RecepcionService(prismaServicio, configServicio, emisores);
  const cifradorServicio = new CifradorService(configServicio);
  const timbraje = new TimbrajeService(
    prismaServicio,
    configServicio,
    emisores,
    new FoliosService(prismaServicio, cifradorServicio, emisores),
  );
  const sii = new SiiService(
    prismaServicio,
    configServicio,
    ColaService.conCola(configServicio, boss),
    emisores,
    empresas,
    importacion,
    recepcion,
    new RegistroService(prismaServicio, configServicio, emisores),
    timbraje,
  );
  const interrumpidas = await sii.marcarInterrumpidas();
  if (interrumpidas > 0)
    log('error', 'tareas del SII interrumpidas por un reinicio', { interrumpidas });
  await boss.work<TrabajoTareaSii>(COLAS.TAREA_SII, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      log('info', 'tarea_sii', { tareaId: job.data.tareaId, jobId: job.id });
      await sii.ejecutar(job.data.tareaId);
      const tarea = await sii.obtener(job.data.tareaId);
      log(tarea.estado === 'completada' ? 'info' : 'error', `tarea_sii ${tarea.estado}`, {
        tareaId: tarea.id,
        avance: tarea.avance,
        ...(tarea.errorCodigo ? { error: tarea.errorCodigo, mensaje: tarea.errorMensaje } : {}),
      });
    }
  });

  /** Avisos de operación con el correo de salida vigente en cada pasada. */
  const avisos = async () => {
    const s = await salida.actual();
    return {
      transporter: s.transporter,
      from: s.from,
      para: s.avisosPara.length > 0 ? s.avisosPara : (config.AVISO_CORREO ?? []),
      url: config.PUBLIC_URL,
    };
  };
  const estadoAvisos = {};
  const estadoVencimientos = {};
  const errorBarrido = (error: unknown) =>
    console.error(JSON.stringify({ nivel: 'error', origen: 'barrido', msg: String(error) }));
  const barrido = setInterval(() => {
    barrer(boss, prisma).catch(errorBarrido);
    avisos()
      .then(async (correoAvisos) => {
        await barrerEnvios(boss, prisma, correoAvisos, estadoAvisos).catch(errorBarrido);
        await barrerVencimientos(prisma, correoAvisos, estadoVencimientos).catch(errorBarrido);
      })
      .catch(errorBarrido);
  }, 60_000);

  // Casilla de intercambio: una lectura a la vez; si quedan mensajes, la siguiente va enseguida.
  let lectura: NodeJS.Timeout | undefined;
  if (config.IMAP_HOST && config.IMAP_USER && config.IMAP_PASS) {
    const lector = new LectorCasilla(
      prisma,
      recepcion,
      {
        host: config.IMAP_HOST,
        port: config.IMAP_PORT,
        user: config.IMAP_USER,
        pass: config.IMAP_PASS,
        carpeta: config.IMAP_CARPETA,
        desde: config.IMAP_DESDE,
      },
      salida,
    );
    const leer = async (): Promise<void> => {
      let siguiente = config.IMAP_INTERVALO_SEGUNDOS * 1000;
      try {
        const r = await lector.leer();
        if (r.mensajes > 0) log('info', 'casilla leída', { ...r });
        if (r.pendientes) siguiente = 5_000;
      } catch (error) {
        log('error', 'casilla', { msg: String(error) });
      }
      lectura = setTimeout(() => void leer(), siguiente);
    };
    lectura = setTimeout(() => void leer(), 10_000);
  }

  const correoInicial = await salida.actual().catch(() => null);
  log('info', 'worker listo', {
    ambiente: config.AMBIENTE,
    smtp:
      correoInicial?.origen === 'app'
        ? 'configurado en la app'
        : config.SMTP_HOST
          ? `${config.SMTP_HOST}:${config.SMTP_PORT}`
          : 'sin configurar',
    imap: config.IMAP_HOST
      ? `${config.IMAP_HOST}:${config.IMAP_PORT}/${config.IMAP_CARPETA}`
      : 'sin configurar',
  });

  const detener = async (): Promise<void> => {
    clearInterval(barrido);
    if (lectura) clearTimeout(lectura);
    await boss.stop({ graceful: true });
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void detener());
  process.on('SIGINT', () => void detener());
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
