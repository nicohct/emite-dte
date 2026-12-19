/**
 * Sobre EnvioDTE sintético de un proveedor de prueba a nombre de un receptor, para probar la
 * recepción por la casilla de intercambio en desarrollo (docs/05, «Recepción»). Todo sintético:
 * certificado autofirmado y CAF con llave propia (IDK 100 = certificación, o 300 = producción).
 *
 *   pnpm --filter @emite-dte/dte-core exec tsx scripts/sobre-prueba-recepcion.ts <rutReceptor> <folio> [produccion] > sobre.xml
 */
import { cargarCaf } from '../src/caf';
import { cargarCertificado } from '../src/certificado';
import { construirSobre, emitirDte } from '../src/emision';
import { EMISOR_PRUEBA, RECEPTOR_PRUEBA, facturaPrueba } from '../src/pruebas/fixtures';
import { cafSintetico, certificadoSintetico } from '../src/pruebas/material';

const [rutReceptor, folioTexto, ambiente] = process.argv.slice(2);
if (!rutReceptor || !folioTexto) {
  console.error('Uso: sobre-prueba-recepcion.ts <rutReceptor> <folio> [produccion]');
  process.exit(1);
}
const folio = Number(folioTexto);
const produccion = ambiente === 'produccion';
const { pfx, clave } = certificadoSintetico('11111111-1', 'FIRMANTE DE PRUEBA');
const cert = cargarCertificado(pfx, clave);
const caf = cargarCaf(
  cafSintetico(EMISOR_PRUEBA.rut, 33, folio, folio + 9, produccion ? 300 : 100),
);
const dte = emitirDte(
  facturaPrueba({
    folio,
    receptor: { ...RECEPTOR_PRUEBA, rut: rutReceptor, razonSocial: 'RECEPTOR DE PRUEBA' },
    items: [{ nombre: 'Insumo de prueba', cantidad: 3, unidad: 'UN', precioUnitario: 2500 }],
  }),
  caf,
  cert,
);
// Los bytes tal cual: el sobre va en ISO-8859-1.
process.stdout.write(
  Buffer.from(
    construirSobre([dte], cert, {
      rutEmisor: EMISOR_PRUEBA.rut,
      rutEnvia: cert.rut,
      rutReceptor,
      resolucion: produccion
        ? { numero: 80, fecha: '2014-08-22' }
        : { numero: 0, fecha: '2026-01-06' },
    }),
    'latin1',
  ),
);
