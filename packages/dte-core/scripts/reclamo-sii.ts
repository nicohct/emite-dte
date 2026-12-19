/**
 * Consulta los eventos de aceptación o reclamo de un documento recibido en el SII (WSRECLAMO) y,
 * si se pide, registra una acción. Sirve para probar el servicio sin la API.
 *
 *   RUT_EMISOR=76000000-K TIPO=33 FOLIO=15 pnpm --filter @emite-dte/dte-core exec tsx scripts/reclamo-sii.ts
 *
 * ACCION=ACD|ERM|RCD|RFP|RFT registra esa acción; es definitiva ante el SII, así que exige además
 * CONFIRMAR_SII=1. Lee PFX_PATH, PFX_PASSWORD y SII_AMBIENTE (certificacion por omisión) del .env
 * de la raíz; producción exige SII_PERMITIR_PRODUCCION=1. El certificado es el del receptor.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  ACCIONES_RECIBIDO,
  ReclamoSiiDevlas,
  cargarCertificado,
  type AccionRecibido,
  type Ambiente,
} from '../src';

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

function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta ${nombre}`);
  return valor;
}

async function main(): Promise<void> {
  cargarEnv(join(RAIZ, '.env'));
  const ambiente = (process.env.SII_AMBIENTE ?? 'certificacion') as Ambiente;
  if (ambiente === 'produccion' && process.env.SII_PERMITIR_PRODUCCION !== '1') {
    throw new Error('Producción exige SII_PERMITIR_PRODUCCION=1');
  }
  const cert = cargarCertificado(
    readFileSync(resolve(RAIZ, requerida('PFX_PATH'))),
    requerida('PFX_PASSWORD'),
  );
  const doc = {
    rutEmisor: requerida('RUT_EMISOR'),
    tipo: Number(requerida('TIPO')),
    folio: Number(requerida('FOLIO')),
  };
  const sii = new ReclamoSiiDevlas(cert, ambiente);
  console.log(`Ambiente ${ambiente}, certificado de ${cert.rut}`);

  const accion = process.env.ACCION as AccionRecibido | undefined;
  if (accion) {
    if (!(accion in ACCIONES_RECIBIDO)) throw new Error(`ACCION inválida: ${accion}`);
    if (process.env.CONFIRMAR_SII !== '1') {
      throw new Error(`${ACCIONES_RECIBIDO[accion]} es definitivo: confirme con CONFIRMAR_SII=1`);
    }
    const r = await sii.registrar(doc, accion);
    console.log(`Registrar ${accion}: [${r.codigo}] ${r.glosa}`);
  }
  const e = await sii.eventos(doc);
  console.log(`Eventos: [${e.codigo}] ${e.glosa}`);
  for (const ev of e.eventos) {
    console.log(`  ${ev.fecha}  ${ev.accion}  ${ev.glosa}  (${ev.rutResponsable})`);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
