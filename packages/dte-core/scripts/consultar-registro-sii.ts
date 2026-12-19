/**
 * Consulta de sólo lectura en el portal del SII, en UNA sesión con el certificado: para cada mes
 * entre DESDE y HASTA (AAAA-MM), los documentos emitidos uno por uno (consemitidos) y los totales
 * del RCV oficial de ventas (consdcv, estado REGISTRO); al final, el respaldo MiPyme del mismo
 * período, emitidos y recibidos por separado. Sirve para saber qué folios existen en un período
 * en que el sistema que emitía no dejó los XML.
 *
 *   CONFIRMAR_SII=1 DESDE=2025-12 HASTA=2026-05 pnpm --filter @emite-dte/dte-core exec tsx scripts/consultar-registro-sii.ts
 *
 * SOLO_REGISTRO=1 omite el detalle por documento (consemitidos), que puede venir vacío o caerse
 * con 503 aunque el RCV tenga los totales; SIN_RESPALDO=1 omite el respaldo.
 *
 * Lee PFX_PATH, PFX_PASSWORD y EMISOR_JSON (el RUT) del .env de la raíz. Guarda las respuestas
 * tal cual en privado/salidas/registro-sii-<fecha>/ (tienen RUT y montos de terceros: nunca al
 * repositorio) y muestra un resumen por mes y tipo.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { conPortalSii, type DocumentoConsultaSii } from '../src';

const RAIZ = resolve(__dirname, '..', '..', '..');

function cargarEnv(ruta: string): void {
  if (!existsSync(ruta)) return;
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (!m || linea.trim().startsWith('#')) continue;
    const [, clave, valorCrudo] = m;
    if (process.env[clave!] === undefined) {
      process.env[clave!] = valorCrudo!.replace(/^["']|["']$/g, '');
    }
  }
}

function meses(desde: string, hasta: string): string[] {
  const salida: string[] = [];
  let [a, m] = desde.split('-').map(Number) as [number, number];
  const [ah, mh] = hasta.split('-').map(Number) as [number, number];
  while (a < ah || (a === ah && m <= mh)) {
    salida.push(`${a}-${String(m).padStart(2, '0')}`);
    m++;
    if (m === 13) {
      a++;
      m = 1;
    }
  }
  return salida;
}

function ultimoDia(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return `${periodo}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** El folio viene con distintos nombres según el método del SII. */
function folioDe(d: DocumentoConsultaSii): number | null {
  for (const k of ['folio', 'detNroDoc', 'nroDoc', 'folioDoc', 'numero']) {
    const v = Number(d[k]);
    if (Number.isInteger(v) && v > 0) return v;
  }
  return null;
}

async function main(): Promise<void> {
  cargarEnv(join(RAIZ, '.env'));
  if (process.env.CONFIRMAR_SII !== '1') {
    throw new Error('Entra al portal del SII con el certificado: confirme con CONFIRMAR_SII=1');
  }
  const desde = process.env.DESDE;
  const hasta = process.env.HASTA;
  if (!desde || !hasta || !/^\d{4}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}$/.test(hasta)) {
    throw new Error('Indique DESDE y HASTA como AAAA-MM');
  }
  const pfx = readFileSync(resolve(RAIZ, process.env.PFX_PATH ?? ''));
  const clave = process.env.PFX_PASSWORD ?? '';
  const rut = (
    JSON.parse(readFileSync(resolve(RAIZ, process.env.EMISOR_JSON ?? ''), 'utf8')) as {
      rut: string;
    }
  ).rut;
  const carpeta = join(
    RAIZ,
    'privado',
    'salidas',
    `registro-sii-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}`,
  );
  mkdirSync(carpeta, { recursive: true });
  const guardar = (nombre: string, datos: unknown) =>
    writeFileSync(join(carpeta, nombre), JSON.stringify(datos, null, 2));

  const lista = meses(desde, hasta);
  console.log(
    `Una sesión con el SII: ${lista.length} meses (${desde} a ${hasta}). Salida: ${carpeta}`,
  );
  await conPortalSii(pfx, clave, async (sii) => {
    for (const periodo of lista) {
      // El detalle por documento puede venir vacío o caerse (503) aunque el RCV tenga totales:
      // con SOLO_REGISTRO=1 se omite, y un error en él no detiene el resto.
      let ventas: Awaited<ReturnType<typeof sii.documentosDelPeriodo>> = {
        resumen: [],
        documentos: [],
      };
      if (process.env.SOLO_REGISTRO !== '1') {
        try {
          ventas = await sii.documentosDelPeriodo(rut, periodo, 'ventas');
          guardar(`ventas-${periodo}.json`, ventas);
        } catch (error) {
          console.log(
            `${periodo}  detalle no disponible: ${(error as Error).message.slice(0, 120)}`,
          );
        }
      }
      const registro = await sii.resumenRegistro(rut, periodo, 'ventas');
      guardar(`registro-venta-${periodo}.json`, registro);
      const porTipo = new Map<number, number[]>();
      for (const d of ventas.documentos) {
        const f = folioDe(d);
        porTipo.set(d.tipoDoc, [...(porTipo.get(d.tipoDoc) ?? []), ...(f ? [f] : [])]);
      }
      const linea = [...porTipo]
        .sort(([a], [b]) => a - b)
        .map(([t, fs]) => {
          fs.sort((a, b) => a - b);
          return `T${t}: ${fs.length} (folios ${fs[0] ?? '?'}–${fs.at(-1) ?? '?'})`;
        })
        .join(' · ');
      const enRegistro = registro.resumen
        .map(
          (r) =>
            `T${String(r.rsmnTipoDocInteger ?? r.dcvTipoDoc ?? r.tipoDoc ?? '?')}=${String(r.rsmnTotDoc ?? r.totDoc ?? '?')}`,
        )
        .join(' ');
      console.log(
        `${periodo}  consulta: ${linea || 'sin documentos'}  |  RCV: ${enRegistro || 'vacío'}`,
      );
      if (periodo === lista[0] && ventas.documentos[0]) {
        console.log(`  (campos de un documento: ${Object.keys(ventas.documentos[0]).join(', ')})`);
      }
    }

    // El respaldo MiPyme del mismo período, cada origen por separado.
    for (const origen of process.env.SIN_RESPALDO === '1'
      ? []
      : (['emitidos', 'recibidos'] as const)) {
      let tramos = 0;
      const r = await sii.descargarRespaldo(rut, {
        origen,
        // RESPALDO_DESDE (AAAA-MM-DD) amplía el respaldo hacia atrás sin repetir meses del RCV.
        desde: process.env.RESPALDO_DESDE ?? `${desde}-01`,
        hasta: ultimoDia(hasta),
        alTramo: async (t) => {
          tramos++;
          writeFileSync(join(carpeta, `respaldo-${origen}-${t.desde}_${t.hasta}.xml`), t.contenido);
        },
      });
      console.log(
        `Respaldo ${origen} ${desde} a ${hasta}: ${r.total} documento(s) en ${tramos} tramo(s)`,
      );
    }
  });
  console.log('Sesión cerrada en el SII.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
