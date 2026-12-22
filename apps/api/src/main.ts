import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { conContexto } from './auth/contexto';
import { cabecerasSeguridad, hashesScriptsEnLinea, politicaWeb } from './comun/cabeceras';
import { cargarConfig, habilitarBigIntEnJson } from './config';
import { servirOpenApi } from './openapi/servir';

async function bootstrap(): Promise<void> {
  const config = cargarConfig();
  process.env.TZ = config.TZ;
  habilitarBigIntEnJson();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: true,
    // El reenvío al conector necesita el cuerpo original de JSON y formularios (conector/).
    rawBody: true,
  });
  app.useBodyParser('json', { limit: '5mb' }); // un PFX en base64 cabe de sobra
  app.set('trust proxy', config.TRUST_PROXY);
  app.disable('x-powered-by');
  // En producción la misma imagen sirve la SPA compilada desde WEB_DIST.
  const webDist = config.WEB_DIST ?? join(__dirname, '..', 'public');
  const indice = join(webDist, 'index.html');
  const hayWeb = existsSync(indice);
  app.use(
    cabecerasSeguridad({
      https: config.PUBLIC_URL?.startsWith('https://') ?? false,
      csp: politicaWeb(hayWeb ? hashesScriptsEnLinea(readFileSync(indice, 'utf8')) : []),
    }),
  );
  // Contexto por petición: el guard guarda ahí quién llama y los servicios lo consultan
  // (emisor permitido, actor de eventos y auditoría). Va después del body parser: sus callbacks de
  // stream no conservan el contexto asíncrono (si se pierde, el guard falla cerrado con un 500).
  app.use((_req: Request, _res: Response, next: NextFunction) => conContexto({}, next));
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  servirOpenApi(app, AppModule, `0.1.0+${config.GIT_SHA.slice(0, 7)}`);

  if (hayWeb) {
    app.useStaticAssets(webDist);
    // Rutas del cliente (/documentos/…): cualquier GET que no sea de la API ni un archivo → index.html.
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || /\.[a-z0-9]+$/i.test(req.path)) {
        next();
        return;
      }
      res.sendFile(indice);
    });
  }

  await app.listen(config.PORT);
  console.log(
    JSON.stringify({
      nivel: 'info',
      msg: 'api escuchando',
      puerto: config.PORT,
      ambiente: config.AMBIENTE,
      sha: config.GIT_SHA,
    }),
  );
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
