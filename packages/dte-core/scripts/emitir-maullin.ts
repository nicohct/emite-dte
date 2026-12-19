/**
 * Emite un DTE de prueba en el ambiente de certificación del SII (Maullin) y consulta el
 * estado del envío hasta un estado final. Fase 1.
 *
 *   pnpm --filter @emite-dte/dte-core emitir:maullin            # factura 33 (por defecto)
 *   TIPO=61 FOLIO=1 REF_FOLIO=15 pnpm --filter @emite-dte/dte-core emitir:maullin   # NC que anula la 15
 *   TIPO=52 FOLIO=101 pnpm --filter @emite-dte/dte-core emitir:maullin               # guía de despacho
 *
 * Lee la configuración del .env de la raíz (nunca por argumentos, para que la clave del PFX no
 * quede en el historial de la consola): PFX_PATH, PFX_PASSWORD, EMISOR_JSON, SII_NRO_RESOL,
 * SII_FCH_RESOL, SII_AMBIENTE (debe ser "certificacion"; producción exige
 * SII_PERMITIR_PRODUCCION=1). Variables de este envío: TIPO, FOLIO, CAF_PATH (si no se indica se
 * busca privado/caf/CAF_<TIPO>_*.xml), REF_FOLIO y REF_FECHA (referencia para 61/56).
 * Guarda los XML generados y las respuestas en privado/salidas/<fecha>_T<tipo>F<folio>/.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { esTipoDte } from '@emite-dte/shared';
import {
  SiiGatewayDevlas,
  cargarCaf,
  cargarCertificado,
  construirSobre,
  diasParaVencer,
  emitirDte,
  esEstadoFinal,
  fechaChile,
  type DocumentoDte,
  type Emisor,
} from '../src';

const RAIZ = resolve(__dirname, '..', '..', '..');

function cargarEnv(ruta: string): void {
  if (!existsSync(ruta)) return;
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (!m || linea.trim().startsWith('#')) continue;
    const [, clave, valorCrudo] = m;
    const valor = valorCrudo!.replace(/^["']|["']$/g, '');
    if (process.env[clave!] === undefined) process.env[clave!] = valor;
  }
}

function requerido(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta ${nombre} en .env`);
  return valor;
}

function dormir(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function buscarCaf(tipo: number): string {
  if (process.env.CAF_PATH && !process.env.TIPO) return resolve(RAIZ, process.env.CAF_PATH);
  const carpeta = join(RAIZ, 'privado', 'caf');
  const candidato = readdirSync(carpeta).find((n) => n.startsWith(`CAF_${tipo}_`));
  if (!candidato) throw new Error(`No hay CAF para el tipo ${tipo} en ${carpeta}`);
  return join(carpeta, candidato);
}

const RECEPTOR_PRUEBA = {
  rut: '60803000-K',
  razonSocial: 'SERVICIO DE IMPUESTOS INTERNOS',
  giro: 'GOBIERNO',
  direccion: 'TEATINOS 120',
  comuna: 'Santiago',
  ciudad: 'Santiago',
};

const ITEMS_PRUEBA = [
  { nombre: 'Prueba de emision Emite DTE', cantidad: 1, unidad: 'UN', precioUnitario: 1000 },
];

function armarDocumento(tipo: number, folio: number, emisor: Emisor): DocumentoDte {
  if (!esTipoDte(tipo)) throw new Error(`Tipo de DTE no soportado: ${tipo}`);
  const base: DocumentoDte = {
    tipo,
    folio,
    fechaEmision: fechaChile(),
    formaPago: 1,
    emisor,
    receptor: RECEPTOR_PRUEBA,
    items: ITEMS_PRUEBA,
  };
  switch (tipo) {
    case 61:
    case 56:
      return {
        ...base,
        referencias: [
          {
            tipoDocumento: process.env.REF_TIPO ?? '33',
            folio: process.env.REF_FOLIO ?? '15',
            fecha: process.env.REF_FECHA ?? fechaChile(),
            codigo: tipo === 61 ? 1 : 3,
            razon: tipo === 61 ? 'Anula factura de prueba' : 'Corrige montos de prueba',
          },
        ],
      };
    case 52:
      return {
        ...base,
        formaPago: undefined,
        guia: { indTraslado: 1, tipoDespacho: 2 },
        // Datos sintéticos de la Res. Ex. SII 144/2026; el RUT del chofer es de prueba.
        transporte: {
          patente: 'ZZZZ99',
          rutTransportista: base.emisor.rut,
          rutChofer: '11111111-1',
          nombreChofer: 'Chofer de Prueba',
          fechaSalida: base.fechaEmision,
        },
      };
    default:
      return base;
  }
}

async function main(): Promise<void> {
  cargarEnv(join(RAIZ, '.env'));
  process.env.TZ = 'America/Santiago';

  const ambiente = process.env.SII_AMBIENTE ?? 'certificacion';
  if (ambiente !== 'certificacion' && process.env.SII_PERMITIR_PRODUCCION !== '1') {
    throw new Error(
      'Este script sólo emite en certificación. Para producción: SII_PERMITIR_PRODUCCION=1',
    );
  }
  if (ambiente !== 'certificacion' && ambiente !== 'produccion')
    throw new Error('SII_AMBIENTE inválido');

  const pfxPath = resolve(RAIZ, requerido('PFX_PATH'));
  const cert = cargarCertificado(readFileSync(pfxPath), requerido('PFX_PASSWORD'));
  console.log(`Certificado: ${cert.rut}, vence en ${diasParaVencer(cert)} días`);

  const emisor = JSON.parse(
    readFileSync(resolve(RAIZ, requerido('EMISOR_JSON')), 'utf8'),
  ) as Emisor;
  const tipo = Number(process.env.TIPO ?? '33');
  const cafPath = buscarCaf(tipo);
  const caf = cargarCaf(readFileSync(cafPath, 'latin1'));
  console.log(
    `CAF: tipo ${caf.tipo}, folios ${caf.folioDesde}-${caf.folioHasta}, autorizado ${caf.fechaAutorizacion}, certificación=${caf.esCertificacion}`,
  );
  if ((ambiente === 'certificacion') !== caf.esCertificacion) {
    throw new Error('El CAF no corresponde al ambiente elegido');
  }
  if (caf.tipo !== tipo) throw new Error(`El CAF es del tipo ${caf.tipo}, se pidió ${tipo}`);

  const folio = Number(process.env.FOLIO ?? String(caf.folioDesde));
  const doc = armarDocumento(tipo, folio, emisor);
  const emitido = emitirDte(doc, caf, cert);
  const resolucion = {
    numero: Number(process.env.SII_NRO_RESOL ?? '0'),
    fecha: requerido('SII_FCH_RESOL'),
  };
  const sobreSii = construirSobre([emitido], cert, {
    rutEmisor: emisor.rut,
    rutEnvia: cert.rut,
    resolucion,
  });

  const salida = join(RAIZ, 'privado', 'salidas', `${fechaChile()}_T${doc.tipo}F${folio}`);
  mkdirSync(salida, { recursive: true });
  writeFileSync(join(salida, 'dte.xml'), Buffer.from(emitido.firmado.xml, 'latin1'));
  writeFileSync(join(salida, 'envio-sii.xml'), Buffer.from(sobreSii, 'latin1'));
  console.log(
    `Documento T${doc.tipo}F${folio} firmado, total ${emitido.firmado.totales.total}. XML en ${salida}`,
  );

  const gateway = new SiiGatewayDevlas(cert, ambiente);
  const envio = await gateway.enviarSobre(sobreSii, emisor.rut, cert.rut);
  writeFileSync(join(salida, 'respuesta-upload.txt'), envio.respuesta);
  console.log(`Enviado a ${ambiente}. TrackID: ${envio.trackId}`);

  for (let intento = 1; intento <= 12; intento += 1) {
    await dormir(intento === 1 ? 5_000 : 15_000);
    const estado = await gateway.consultarEnvio(envio.trackId, emisor.rut);
    writeFileSync(join(salida, `estado-${intento}.txt`), estado.respuesta);
    console.log(`Estado ${intento}: ${estado.estado} ${estado.glosa}`);
    if (esEstadoFinal(estado.estado)) {
      console.log(
        estado.estado === 'EPR'
          ? 'HITO: envío procesado sin reparos'
          : `Resultado final: ${estado.estado}`,
      );
      return;
    }
  }
  console.log('El SII sigue procesando; consultar más tarde con el TrackID.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  if (error && typeof error === 'object' && 'respuesta' in error) {
    console.error(String((error as { respuesta?: string }).respuesta).slice(0, 2000));
  }
  process.exit(1);
});
