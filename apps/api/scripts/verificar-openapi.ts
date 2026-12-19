/**
 * Compara respuestas reales de una API levantada con los esquemas de respuesta del documento
 * OpenAPI (`src/openapi/respuestas.ts`, escritos a mano): cada campo documentado con su tipo y
 * ningún campo sin documentar. Sólo lee; correrlo tras cambiar lo que devuelve una ruta.
 *
 *   VERIFICAR_EMAIL=admin@… VERIFICAR_CLAVE=… pnpm --filter @emite-dte/api verificar-openapi
 *
 * Usa un usuario admin (o `API_KEY_ADMIN` del .env si no se indica usuario) contra `API_URL`
 * (por omisión http://localhost:3000). Necesita datos en la base: un emisor con documentos.
 */
import { z, type ZodTypeAny } from 'zod';
import * as R from '../src/openapi/respuestas';

const API = `${process.env.API_URL ?? 'http://localhost:3000'}/api/v1`;

/** Campos del valor que el esquema no declara, a cualquier profundidad. */
function sobrantes(esquema: ZodTypeAny, valor: unknown, camino = ''): string[] {
  let s = esquema;
  for (;;) {
    const def = s._def as { typeName: string; innerType?: ZodTypeAny; schema?: ZodTypeAny };
    if (['ZodNullable', 'ZodOptional', 'ZodDefault'].includes(def.typeName)) s = def.innerType!;
    else if (def.typeName === 'ZodEffects') s = def.schema!;
    else break;
  }
  if (valor === null || valor === undefined) return [];
  if (s instanceof z.ZodArray) {
    return (valor as unknown[]).flatMap((v) =>
      sobrantes(s.element as ZodTypeAny, v, `${camino}[]`),
    );
  }
  if (s instanceof z.ZodDiscriminatedUnion) {
    const u = s as z.ZodDiscriminatedUnion<string, z.ZodDiscriminatedUnionOption<string>[]>;
    const opcion = u.optionsMap.get((valor as Record<string, z.Primitive>)[u.discriminator]!);
    return opcion ? sobrantes(opcion, valor, camino) : [];
  }
  if (!(s instanceof z.ZodObject)) return [];
  const forma = s.shape as Record<string, ZodTypeAny>;
  const objeto = valor as Record<string, unknown>;
  const extra =
    s._def.unknownKeys === 'passthrough'
      ? []
      : Object.keys(objeto)
          .filter((k) => !(k in forma))
          .map((k) => `${camino}.${k}`);
  return [
    ...extra,
    ...Object.keys(forma).flatMap((k) => sobrantes(forma[k]!, objeto[k], `${camino}.${k}`)),
  ];
}

let fallas = 0;
function revisar(nombre: string, esquema: ZodTypeAny, valor: unknown): void {
  const r = esquema.safeParse(valor);
  const extra = [...new Set(sobrantes(esquema, valor))];
  const tipos = r.success
    ? []
    : [
        ...new Set(
          r.error.issues.map(
            (i) => `${i.path.filter((p) => typeof p === 'string').join('.')}: ${i.message}`,
          ),
        ),
      ];
  const ok = tipos.length === 0 && extra.length === 0;
  if (!ok) fallas++;
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}`);
  if (tipos.length) console.log(`      tipos: ${tipos.slice(0, 8).join(' | ')}`);
  if (extra.length) console.log(`      sin documentar: ${extra.slice(0, 12).join(', ')}`);
}

async function credencial(): Promise<{ headers: Record<string, string>; sesion?: unknown }> {
  const email = process.env.VERIFICAR_EMAIL;
  if (email) {
    const r = await fetch(`${API}/auth/iniciar-sesion`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, clave: process.env.VERIFICAR_CLAVE }),
    });
    if (!r.ok) throw new Error(`No se pudo iniciar sesión: ${r.status}`);
    return {
      headers: { cookie: r.headers.get('set-cookie')!.split(';')[0]! },
      sesion: await r.json(),
    };
  }
  if (!process.env.API_KEY_ADMIN)
    throw new Error('Indique VERIFICAR_EMAIL y VERIFICAR_CLAVE, o API_KEY_ADMIN');
  return { headers: { authorization: `Bearer ${process.env.API_KEY_ADMIN}` } };
}

async function main(): Promise<void> {
  const { headers, sesion } = await credencial();
  const get = async <T = unknown>(ruta: string): Promise<T> => {
    const r = await fetch(API + ruta, { headers });
    if (!r.ok) throw new Error(`GET ${ruta} → ${r.status}`);
    return (await r.json()) as T;
  };

  revisar('GET /salud', R.Salud, await get('/salud'));
  revisar('GET /auth/yo', R.Yo, await get('/auth/yo'));
  if (sesion) revisar('POST /auth/iniciar-sesion', R.Sesion, sesion);
  revisar('GET /usuarios', z.array(R.Usuario), await get('/usuarios'));
  revisar('GET /plantillas/bases', z.record(R.PlantillaConfig), await get('/plantillas/bases'));
  revisar('GET /puesta-en-marcha', R.EstadoPuestaEnMarcha, await get('/puesta-en-marcha'));
  revisar(
    'GET /puesta-en-marcha/pasos',
    R.PasosPuestaEnMarcha,
    await get('/puesta-en-marcha/pasos'),
  );
  const emisores = await get<Array<{ id: string }>>('/emisores');
  revisar('GET /emisores', z.array(R.Emisor), emisores);

  for (const { id: e } of emisores) {
    const dtes = await get<{ data: Array<{ id: string; tipoDte: number; estado: string }> }>(
      `/dtes?emisorId=${e}&limit=200`,
    );
    if (dtes.data.length === 0) continue;
    revisar(
      'GET /emisores/{id}/certificados',
      z.array(R.Certificado),
      await get(`/emisores/${e}/certificados`),
    );
    revisar(
      'GET /emisores/{id}/folios',
      z.array(R.ResumenFolios),
      await get(`/emisores/${e}/folios`),
    );
    const plantillas = await get<{ plantillas: Array<{ id: string }> }>(
      `/emisores/${e}/plantillas`,
    );
    revisar('GET /emisores/{id}/plantillas', R.PlantillasEmisor, plantillas);
    if (plantillas.plantillas[0])
      revisar(
        'GET /plantillas/{id}',
        R.Plantilla,
        await get(`/plantillas/${plantillas.plantillas[0].id}`),
      );
    revisar(
      'GET /emisores/{id}/plantilla',
      R.PlantillaConfig,
      await get(`/emisores/${e}/plantilla`),
    );
    revisar('GET /emisores/{id}/api-keys', z.array(R.ApiKey), await get(`/emisores/${e}/api-keys`));
    const webhooks = await get<Array<{ id: string }>>(`/emisores/${e}/webhooks`);
    revisar('GET /emisores/{id}/webhooks', z.array(R.Webhook), webhooks);
    const entregas = (
      await Promise.all(
        webhooks.map((w) =>
          get<Array<{ evento: string; cuerpo: string }>>(`/webhooks/${w.id}/entregas`),
        ),
      )
    ).flat();
    revisar('GET /webhooks/{id}/entregas', z.array(R.WebhookEntrega), entregas);
    for (const evento of new Set(entregas.map((x) => x.evento))) {
      revisar(
        `cuerpo de ${evento}`,
        R.EventoWebhook,
        JSON.parse(entregas.find((x) => x.evento === evento)!.cuerpo),
      );
    }
    const empresas = await get<{ data: Array<{ id: string; rut: string | null }> }>(
      `/empresas?emisorId=${e}&limit=200`,
    );
    revisar('GET /empresas', R.pagina(R.Empresa, 'PaginaEmpresas'), empresas);
    if (empresas.data[0])
      revisar('GET /empresas/{id}', R.Empresa, await get(`/empresas/${empresas.data[0].id}`));
    const productos = await get<{ data: Array<{ id: string }> }>(
      `/productos?emisorId=${e}&limit=200`,
    );
    revisar('GET /productos', R.pagina(R.Producto, 'PaginaProductos'), productos);
    if (productos.data[0]) {
      revisar(
        'GET /productos/{id}',
        R.ProductoDetalle,
        await get(`/productos/${productos.data[0].id}`),
      );
    }
    revisar('GET /dtes', R.pagina(R.DteListado, 'PaginaDtes'), dtes);
    // Un documento por combinación de tipo y estado: borradores, emitidos, aceptados, guías, notas.
    const muestras = new Map(dtes.data.map((d) => [`${d.tipoDte} ${d.estado}`, d.id]));
    for (const [cual, id] of muestras) {
      revisar(`GET /dtes/{id} (${cual})`, R.Dte, await get(`/dtes/${id}`));
      revisar(
        `GET /dtes/{id}/eventos (${cual})`,
        z.array(R.DteEvento),
        await get(`/dtes/${id}/eventos`),
      );
    }
    revisar(
      'GET /dtes-sin-xml',
      R.pagina(R.DteSinXml, 'PaginaDtesSinXml'),
      await get(`/dtes-sin-xml?emisorId=${e}&limit=200`),
    );
    const recibidos = await get<{ data: Array<{ id: string }> }>(
      `/recibidos?emisorId=${e}&limit=200`,
    );
    revisar('GET /recibidos', R.pagina(R.Recibido, 'PaginaRecibidos'), recibidos);
    if (recibidos.data[0])
      revisar(
        'GET /recibidos/{id}',
        R.RecibidoDetalle,
        await get(`/recibidos/${recibidos.data[0].id}`),
      );
    const ordenes = await get<{ data: Array<{ id: string }> }>(
      `/ordenes-compra?emisorId=${e}&estado=${['borrador', 'enviada', 'confirmada', 'recibida_parcial', 'recibida', 'cerrada', 'anulada'].join(',')}&limit=200`,
    );
    revisar('GET /ordenes-compra', R.PaginaOrdenesCompra, ordenes);
    for (const o of ordenes.data.slice(0, 5)) {
      revisar(
        'GET /ordenes-compra/{id}',
        R.OrdenCompraDetalle,
        await get(`/ordenes-compra/${o.id}`),
      );
    }
    const inventario = await get<{ data: Array<{ id: string }> }>(
      `/inventario?emisorId=${e}&activo=todos`,
    );
    revisar('GET /inventario', R.ListadoInventario, inventario);
    for (const p of inventario.data.slice(0, 5)) {
      const ficha = await get<{ preciosCompra: unknown[] }>(`/inventario/productos/${p.id}`);
      revisar('GET /inventario/productos/{id}', R.FichaInventario, ficha);
      revisar(
        'GET /inventario/precios-compra',
        z.array(R.PrecioCompra),
        await get(`/inventario/precios-compra?emisorId=${e}&productoId=${p.id}`),
      );
    }
    const importaciones = await get<Array<{ id: string }>>(`/importaciones?emisorId=${e}`);
    revisar('GET /importaciones', z.array(R.ImportacionListado), importaciones);
    for (const i of importaciones.slice(0, 5)) {
      revisar('GET /importaciones/{id}', R.Importacion, await get(`/importaciones/${i.id}`));
    }
    revisar(
      'GET /gastos',
      R.pagina(R.Gasto, 'PaginaGastos'),
      await get(`/gastos?emisorId=${e}&limit=50`),
    );
    const tareas = await get<Array<{ id: string }>>(`/emisores/${e}/tareas-sii`);
    revisar('GET /emisores/{id}/tareas-sii', z.array(R.TareaSii), tareas);
    if (tareas[0])
      revisar('GET /tareas-sii/{id}', R.TareaSii, await get(`/tareas-sii/${tareas[0].id}`));
    // Sin `sii`: sólo la base, para no consultar el portal en cada verificación.
    const bandeja = await get<{ data: Array<{ rutEmisor: string }> }>(
      `/recibidos?emisorId=${e}&limit=1`,
    );
    for (const rut of [empresas.data[0]?.rut, bandeja.data[0]?.rutEmisor].filter(Boolean)) {
      revisar(
        'GET /emisores/{id}/contribuyentes/{rut}',
        R.DatosContribuyente,
        await get(`/emisores/${e}/contribuyentes/${rut}?sii=false`),
      );
    }
    const periodos = await get<Array<{ periodo: string }>>(`/registro/periodos?emisorId=${e}`);
    revisar('GET /registro/periodos', R.RcvPeriodos, periodos);
    revisar('GET /registro/config', R.ConfigIva, await get(`/registro/config?emisorId=${e}`));
    if (periodos[0]) {
      const p = periodos[0].periodo;
      revisar('GET /registro/{periodo}', R.RcvPeriodo, await get(`/registro/${p}?emisorId=${e}`));
      revisar(
        'GET /registro/{periodo}/documentos',
        R.pagina(R.RcvDocumento, 'PaginaRcvDocumentos'),
        await get(`/registro/${p}/documentos?emisorId=${e}&operacion=ventas&limit=200`),
      );
      revisar(
        'GET /registro/{periodo}/iva',
        R.CalculoIva,
        await get(`/registro/${p}/iva?emisorId=${e}`),
      );
    }
    const panel = await get<{
      clientes: Array<{ empresaId: string | null }>;
      productos: Array<{ productoId: string }>;
    }>(`/reportes/panel?emisorId=${e}`);
    revisar('GET /reportes/panel', R.PanelVentas, panel);
    const cliente = panel.clientes.find((c) => c.empresaId)?.empresaId ?? empresas.data[0]?.id;
    if (cliente)
      revisar(
        'GET /reportes/clientes/{id}',
        R.FichaCliente,
        await get(`/reportes/clientes/${cliente}`),
      );
    const producto = panel.productos[0]?.productoId ?? productos.data[0]?.id;
    if (producto)
      revisar(
        'GET /reportes/productos/{id}',
        R.FichaProducto,
        await get(`/reportes/productos/${producto}`),
      );
    const envios = await get<Array<{ id: string }>>(`/envios-sii?emisorId=${e}`);
    revisar('GET /envios-sii', z.array(R.EnvioListado), envios);
    if (envios[0])
      revisar('GET /envios-sii/{id}', R.Envio, await get(`/envios-sii/${envios[0].id}`));
    revisar(
      'GET /envios-sii/pendientes',
      z.array(R.EnvioPendiente),
      await get(`/envios-sii/pendientes?emisorId=${e}`),
    );
  }
  console.log(
    fallas
      ? `${fallas} respuestas no coinciden con el documento`
      : 'Todas las respuestas coinciden',
  );
  if (fallas) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
