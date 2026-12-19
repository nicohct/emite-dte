/**
 * Vuelve a preguntar al SII, documento por documento (QueryEstDte), por lo que la base tiene como
 * aceptado. Hasta el 30-10-2026 el sistema daba por aceptado todo documento de un sobre «EPR»
 * sin mirar la estadística, y un sobre procesado puede traer documentos rechazados (CAF vencido,
 * firma): lo que el SII no tiene pasa a «rechazado» con el detalle, y queda en la traza.
 *
 *   pnpm --filter @emite-dte/api reverificar-sii -- [--emisor <rut>] [--desde AAAA-MM-DD] [--aplicar]
 *
 * Sin --aplicar sólo muestra lo que cambiaría. Usa la base, el certificado y el ambiente del .env.
 * Una pausa entre consultas evita que el SII tome la corrida por actividad automatizada.
 */
import { obtenerPrisma } from '@emite-dte/database';
import { SiiGatewayDevlas, cargarCertificado, type SiiGateway } from '@emite-dte/dte-core';
import { parseArgs } from 'node:util';
import { cifradorDesdeEnv } from '../comun/cifrado';
import { cargarConfig } from '../config';

const PAUSA_MS = 1500;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {
      emisor: { type: 'string' },
      desde: { type: 'string' },
      aplicar: { type: 'boolean', default: false },
    },
  });
  const config = cargarConfig();
  process.env.TZ = config.TZ;
  const prisma = obtenerPrisma();
  const cifrador = cifradorDesdeEnv(config.MASTER_KEY);
  try {
    const emisores = await prisma.emisor.findMany({
      where: values.emisor ? { rut: values.emisor.toUpperCase() } : {},
    });
    if (emisores.length === 0) throw new Error('No hay emisores que revisar');
    let revisados = 0;
    let noRecibidos = 0;
    let dudosos = 0;
    for (const emisor of emisores) {
      const fila = await prisma.certificado.findFirst({
        where: { emisorId: emisor.id, activo: true },
      });
      if (!fila) {
        console.log(`${emisor.razonSocial}: sin certificado activo, se omite`);
        continue;
      }
      const gateway: SiiGateway = new SiiGatewayDevlas(
        cargarCertificado(
          cifrador.descifrar(fila.pfxCifrado),
          cifrador.descifrarTexto(fila.pfxPasswordCifrado),
        ),
        emisor.ambiente,
      );
      const dtes = await prisma.dte.findMany({
        where: {
          emisorId: emisor.id,
          origen: 'propio',
          estado: { in: ['aceptado', 'aceptado_reparos'] },
          ...(values.desde ? { fechaEmision: { gte: new Date(`${values.desde}T00:00:00Z`) } } : {}),
        },
        orderBy: [{ tipoDte: 'asc' }, { folio: 'asc' }],
      });
      console.log(
        `${emisor.razonSocial} (${emisor.ambiente}): ${dtes.length} documentos aceptados`,
      );
      for (const dte of dtes) {
        const receptor = dte.receptorSnapshot as { rut?: string } | null;
        if (dte.folio === null || !receptor?.rut) continue;
        revisados += 1;
        const r = await gateway.consultarDocumento({
          rutEmisor: emisor.rut,
          rutReceptor: receptor.rut,
          tipoDte: dte.tipoDte,
          folio: dte.folio,
          fechaEmision: dte.fechaEmision.toISOString().slice(0, 10),
          montoTotal: Number(dte.montoTotal),
        });
        const etiqueta = `${dte.tipoDte}/${dte.folio} (${dte.fechaEmision.toISOString().slice(0, 10)})`;
        if (r.recibido === true) {
          console.log(`  ${etiqueta}: ${r.estado} ${r.glosa}`);
        } else if (r.recibido === false) {
          noRecibidos += 1;
          console.log(
            `  ${etiqueta}: ${r.estado} ${r.glosa}  → rechazado${values.aplicar ? '' : ' (simulado)'}`,
          );
          if (values.aplicar) {
            const detalle =
              `El SII no tiene este documento (${r.estado}: ${r.glosa}) aunque el sobre fue procesado. ` +
              'Corregido en la reverificación del ' +
              new Date().toISOString().slice(0, 10) +
              '; el motivo del rechazo (p. ej. CAF vencido) está en el correo del SII.';
            await prisma.$transaction([
              prisma.dte.update({
                where: { id: dte.id },
                data: { estado: 'rechazado', estadoSii: r.estado, estadoSiiDetalle: detalle },
              }),
              prisma.dteEvento.create({
                data: {
                  dteId: dte.id,
                  tipo: 'estado_sii',
                  actorTipo: 'sistema',
                  payload: {
                    reverificacion: true,
                    estadoAnterior: dte.estado,
                    documento: { estado: r.estado, glosa: r.glosa, recibido: false },
                  },
                },
              }),
            ]);
          }
        } else {
          dudosos += 1;
          console.log(
            `  ${etiqueta}: ${r.estado} ${r.glosa}  → no se pudo determinar, se deja como está`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, PAUSA_MS));
      }
    }
    console.log(
      `\nRevisados ${revisados}; no recibidos por el SII ${noRecibidos}${values.aplicar ? ' (corregidos)' : ' (sin cambios: use --aplicar)'}; sin determinar ${dudosos}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
