/**
 * Carga en la API (local) el emisor, su certificado y los CAF de privado/caf. Lee el .env de la
 * raíz: EMISOR_JSON, PFX_PATH, PFX_PASSWORD, SII_NRO_RESOL, SII_FCH_RESOL, API_URL (por defecto
 * http://localhost:3000) y FOLIOS_INICIALES (JSON tipo → primer folio libre, p. ej.
 * {"33":16,"61":2,"52":102}). La clave del PFX nunca pasa por la línea de comandos.
 *
 *   pnpm --filter @emite-dte/api cargar-emisor
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RAIZ = resolve(__dirname, '..', '..', '..');

function cargarEnv(ruta: string): void {
  if (!existsSync(ruta)) return;
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (!m || linea.trim().startsWith('#')) continue;
    const valor = m[2]!.replace(/^["']|["']$/g, '');
    if (process.env[m[1]!] === undefined) process.env[m[1]!] = valor;
  }
}

function requerido(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta ${nombre} en .env`);
  return valor;
}

async function api<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const base = process.env.API_URL ?? 'http://localhost:3000';
  const r = await fetch(`${base}/api/v1${ruta}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      ...(process.env.API_KEY_ADMIN
        ? { authorization: `Bearer ${process.env.API_KEY_ADMIN}` }
        : {}),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${ruta} → ${r.status}: ${texto.slice(0, 500)}`);
  return texto ? (JSON.parse(texto) as T) : (undefined as T);
}

interface Emisor {
  id: string;
  rut: string;
}

async function main(): Promise<void> {
  cargarEnv(join(RAIZ, '.env'));
  const datos = JSON.parse(readFileSync(resolve(RAIZ, requerido('EMISOR_JSON')), 'utf8')) as Record<
    string,
    unknown
  >;
  const ambiente = process.env.SII_AMBIENTE ?? 'certificacion';

  const existentes = await api<Emisor[]>('GET', '/emisores');
  let emisor = existentes.find((e) => e.rut === datos.rut);
  if (!emisor) {
    emisor = await api<Emisor>('POST', '/emisores', {
      ...datos,
      email: datos.correo,
      correo: undefined,
      nroResolucion: Number(process.env.SII_NRO_RESOL ?? '0'),
      fechaResolucion: requerido('SII_FCH_RESOL'),
      ambiente,
    });
    console.log(`Emisor creado: ${emisor.id} (${emisor.rut}, ${ambiente})`);
  } else {
    console.log(`Emisor existente: ${emisor.id} (${emisor.rut})`);
  }

  const certificados = await api<Array<{ activo: boolean; vigenteHasta: string }>>(
    'GET',
    `/emisores/${emisor.id}/certificados`,
  );
  if (!certificados.some((c) => c.activo)) {
    const pfx = readFileSync(resolve(RAIZ, requerido('PFX_PATH')));
    const cert = await api<{ rutTitular: string; vigenteHasta: string }>(
      'POST',
      `/emisores/${emisor.id}/certificados`,
      {
        pfxBase64: pfx.toString('base64'),
        clave: requerido('PFX_PASSWORD'),
      },
    );
    console.log(`Certificado cargado: ${cert.rutTitular}, vence ${cert.vigenteHasta.slice(0, 10)}`);
  } else {
    console.log('Certificado activo ya cargado');
  }

  const foliosIniciales = JSON.parse(process.env.FOLIOS_INICIALES ?? '{}') as Record<
    string,
    number
  >;
  const carpeta = join(RAIZ, 'privado', 'caf');
  for (const archivo of readdirSync(carpeta).filter((n) => n.endsWith('.xml'))) {
    const xml = readFileSync(join(carpeta, archivo), 'latin1');
    const tipo = /<TD>(\d+)<\/TD>/.exec(xml)?.[1] ?? '';
    try {
      const caf = await api<{
        tipoDte: number;
        folioDesde: number;
        folioHasta: number;
        folioSiguiente: number;
      }>('POST', `/emisores/${emisor.id}/caf`, { xml, folioInicial: foliosIniciales[tipo] });
      console.log(
        `CAF ${archivo}: tipo ${caf.tipoDte}, ${caf.folioDesde}-${caf.folioHasta}, siguiente ${caf.folioSiguiente}`,
      );
    } catch (error) {
      const mensaje = String(error);
      if (mensaje.includes('CAF_DUPLICADO')) console.log(`CAF ${archivo}: ya estaba cargado`);
      else throw error;
    }
  }

  console.log(JSON.stringify(await api('GET', `/emisores/${emisor.id}/folios`), null, 1));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
