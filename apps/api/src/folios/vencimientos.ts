import type { Ambiente, PrismaClient } from '@emite-dte/database';
import { TIPOS_DTE, UMBRALES_AVISO, vencimientoCaf } from '@emite-dte/shared';
import type { Transporter } from 'nodemailer';
import { repararUtf8 } from '../emisores/emisores.service';

/**
 * Avisos por correo de lo que deja de poder emitirse si nadie hace nada: pocos folios, un CAF que
 * el SII deja de aceptar a los 6 meses de autorizado y el certificado digital por vencer. Son las
 * alertas de «Folios y certificado», que antes sólo veía quien entraba a esa pantalla.
 *
 * Va un solo correo con todo lo vigente cuando algo es nuevo, empeoró o cumplió su plazo de
 * repetición: una semana, o un día si el certificado está a 15 días o menos de vencer. Lo avisado
 * se anota en `avisos_vencimiento`; al resolverse la fila se borra, y si vuelve a pasar se avisa
 * otra vez.
 */
export interface Vencimiento {
  /** Estable mientras dure la situación: `folios:<emisor>:<tipo>`, `caf:<id>`, `certificado:<id>`. */
  clave: string;
  /** 1 aviso, 2 pronto, 3 ya pasó. Uno mayor que el ya avisado se avisa de inmediato. */
  nivel: number;
  /** Cada cuántos días se repite mientras siga igual. */
  repetirDias: number;
  emisor: string;
  /** Frase corta, en minúscula: va en el asunto cuando es el único aviso. */
  titulo: string;
  /** Qué pasa y qué hacer. */
  texto: string;
}

/** Lo que se mira de cada emisor: sus CAF del ambiente en que emite y su certificado activo. */
export interface EmisorRevisado {
  id: string;
  razonSocial: string;
  cafs: Array<{
    id: string;
    tipoDte: number;
    folioDesde: number;
    folioHasta: number;
    folioSiguiente: number;
    fechaAutorizacion: Date;
    estado: string;
  }>;
  certificados: Array<{ id: string; nombreTitular: string; vigenteHasta: Date }>;
}

export interface AvisoEnviado {
  clave: string;
  nivel: number;
  enviadoEn: Date;
}

/** Desde cuántos días antes el aviso pasa a «pronto» (nivel 2). */
export const PRONTO = { diasCaf: 7, diasCertificado: 15 };

const SEMANAL = 7;
const DIARIO = 1;
const DIA_MS = 86_400_000;
/** La revisión corre cada hora: sin holgura, un aviso diario se iría corriendo una hora por día. */
const HOLGURA_MS = 30 * 60_000;

/** Fecha de Chile (AAAA-MM-DD) de un instante. */
export function diaChile(instante: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(instante);
}

const diasEntre = (desde: string, hasta: string): number =>
  Math.round((Date.parse(hasta) - Date.parse(desde)) / DIA_MS);

/** AAAA-MM-DD → DD-MM-AAAA. */
const fecha = (dia: string): string => dia.split('-').reverse().join('-');

const cuando = (dias: number): string =>
  dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`;

const nombreTipo = (tipo: number): string =>
  ((TIPOS_DTE as Record<number, string>)[tipo] ?? `tipo ${tipo}`).toLowerCase();

const folios = (n: number): string => (n === 1 ? '1 folio' : `${n} folios`);

/** Lo que hay que avisar hoy (`hoy` en AAAA-MM-DD, fecha de Chile), lo más grave primero. */
export function evaluar(emisores: EmisorRevisado[], hoy: string): Vencimiento[] {
  const avisos: Vencimiento[] = [];
  for (const emisor of emisores) {
    for (const c of emisor.certificados) {
      const vence = diaChile(c.vigenteHasta);
      const dias = diasEntre(hoy, vence);
      if (dias > UMBRALES_AVISO.diasCertificado) continue;
      const pronto = dias <= PRONTO.diasCertificado;
      avisos.push({
        clave: `certificado:${c.id}`,
        nivel: dias < 0 ? 3 : pronto ? 2 : 1,
        repetirDias: pronto ? DIARIO : SEMANAL,
        emisor: emisor.razonSocial,
        titulo:
          dias < 0
            ? `el certificado digital venció el ${fecha(vence)}`
            : `el certificado digital vence ${cuando(dias)}`,
        texto:
          dias < 0
            ? `El certificado digital de ${c.nombreTitular} venció el ${fecha(vence)}: no se puede firmar ni enviar documentos al SII. Cargue el certificado nuevo.`
            : `El certificado digital de ${c.nombreTitular} vence el ${fecha(vence)} (${cuando(dias)}). Renuévelo con su proveedor y cárguelo antes de esa fecha: sin certificado vigente no se puede firmar ni enviar al SII.`,
      });
    }

    const disponibles = new Map<number, number>();
    for (const c of emisor.cafs) {
      const quedan = c.estado === 'activo' ? Math.max(0, c.folioHasta - c.folioSiguiente + 1) : 0;
      const vence = vencimientoCaf(c.fechaAutorizacion).toISOString().slice(0, 10);
      const dias = diasEntre(hoy, vence);
      disponibles.set(c.tipoDte, (disponibles.get(c.tipoDte) ?? 0) + (dias >= 0 ? quedan : 0));
      if (quedan === 0 || dias > UMBRALES_AVISO.diasCaf) continue;
      const caf = `CAF de ${nombreTipo(c.tipoDte)} ${c.folioDesde}–${c.folioHasta}`;
      const sinUsar = `${folios(quedan)} sin usar (${
        quedan === 1 ? c.folioHasta : `${c.folioSiguiente}–${c.folioHasta}`
      })`;
      avisos.push({
        clave: `caf:${c.id}`,
        nivel: dias < 0 ? 3 : dias <= PRONTO.diasCaf ? 2 : 1,
        repetirDias: SEMANAL,
        emisor: emisor.razonSocial,
        titulo:
          dias < 0
            ? `el ${caf} venció con ${folios(quedan)} sin usar`
            : `el ${caf} vence ${cuando(dias)}`,
        texto:
          dias < 0
            ? `El ${caf} venció para el SII el ${fecha(vence)} con ${sinUsar}: el SII rechaza lo que se firme con ellos. Anúlelos en el SII desde la pantalla.`
            : `El ${caf} vence para el SII el ${fecha(vence)} (${cuando(dias)}) y tiene ${sinUsar}. Lo que no se use hasta ese día habrá que anularlo; si va a seguir emitiendo, pida folios nuevos antes.`,
      });
    }

    for (const [tipoDte, quedan] of [...disponibles].sort(([a], [b]) => a - b)) {
      if (quedan >= UMBRALES_AVISO.pocosFolios) continue;
      const tipo = nombreTipo(tipoDte);
      avisos.push({
        clave: `folios:${emisor.id}:${tipoDte}`,
        nivel: quedan === 0 ? 2 : 1,
        repetirDias: SEMANAL,
        emisor: emisor.razonSocial,
        titulo:
          quedan === 0
            ? `no quedan folios de ${tipo}`
            : `${quedan === 1 ? 'queda' : 'quedan'} ${folios(quedan)} de ${tipo}`,
        texto:
          quedan === 0
            ? `No quedan folios de ${tipo}: no se puede emitir ese documento hasta pedir folios al SII.`
            : `${quedan === 1 ? 'Queda' : 'Quedan'} ${folios(quedan)} de ${tipo}. Pida folios nuevos al SII antes de que se acaben.`,
      });
    }
  }
  return avisos.sort((a, b) => b.nivel - a.nivel);
}

/** Hay que mandar el resumen si algo es nuevo, empeoró o cumplió su plazo de repetición. */
export function hayQueAvisar(
  vigentes: Vencimiento[],
  enviados: AvisoEnviado[],
  ahora: Date,
): boolean {
  const previos = new Map(enviados.map((e) => [e.clave, e]));
  return vigentes.some((v) => {
    const previo = previos.get(v.clave);
    if (!previo || v.nivel > previo.nivel) return true;
    return ahora.getTime() - previo.enviadoEn.getTime() >= v.repetirDias * DIA_MS - HOLGURA_MS;
  });
}

export function asuntoAviso(vigentes: Vencimiento[]): string {
  return vigentes.length === 1
    ? `Emite DTE: ${vigentes[0]!.titulo}`
    : `Emite DTE: ${vigentes.length} avisos de folios y certificado`;
}

/** Texto del correo: una línea por situación y dónde se resuelve. */
export function textoAviso(vigentes: Vencimiento[], url?: string): string {
  const emisores = [...new Set(vigentes.map((v) => v.emisor))];
  const varios = emisores.length > 1;
  return [
    `Emite DTE revisó los folios y el certificado${varios ? '' : ` de ${emisores[0]}`}:`,
    '',
    ...vigentes.map((v) => `- ${varios ? `${v.emisor}: ` : ''}${v.texto}`),
    '',
    `Todo se resuelve en «Folios y certificado»${url ? ` (${url.replace(/\/$/, '')}/folios)` : ''}.`,
    `Este aviso se repite cada semana mientras siga igual, y cada día cuando el certificado está a ${PRONTO.diasCertificado} días o menos de vencer.`,
  ].join('\n');
}

/** Emisores de esos ambientes (o sólo uno) con sus CAF y certificado activo. También para Inicio. */
export async function emisoresARevisar(
  prisma: PrismaClient,
  ambientes: Ambiente[],
  emisorId?: string,
): Promise<EmisorRevisado[]> {
  const emisores = await prisma.emisor.findMany({
    where: { ambiente: { in: ambientes }, ...(emisorId ? { id: emisorId } : {}) },
    orderBy: { razonSocial: 'asc' },
    select: {
      id: true,
      razonSocial: true,
      ambiente: true,
      cafs: {
        select: {
          id: true,
          ambiente: true,
          tipoDte: true,
          folioDesde: true,
          folioHasta: true,
          folioSiguiente: true,
          fechaAutorizacion: true,
          estado: true,
        },
        orderBy: [{ tipoDte: 'asc' }, { folioDesde: 'asc' }],
      },
      certificados: {
        where: { activo: true },
        select: { id: true, nombreTitular: true, vigenteHasta: true },
      },
    },
  });
  return emisores.map((e) => ({
    id: e.id,
    razonSocial: e.razonSocial,
    cafs: e.cafs.filter((c) => c.ambiente === e.ambiente),
    // Los certificados cargados antes de leer bien el titular lo guardan con los acentos rotos.
    certificados: e.certificados.map((c) => ({
      ...c,
      nombreTitular: repararUtf8(c.nombreTitular),
    })),
  }));
}

/**
 * Revisa folios, CAF y certificado y manda el resumen si corresponde. Sólo emisores en producción
 * por omisión: en certificación los CAF de prueba viven vencidos o con un folio y sería ruido. Sin
 * transporte o sin remitente no anota nada: la próxima revisión lo vuelve a intentar.
 */
export async function avisarVencimientos(
  prisma: PrismaClient,
  ahora: Date,
  correo: { transporter?: Transporter; from?: string; para: string[]; url?: string },
  ambientes: Ambiente[] = ['produccion'],
): Promise<{ avisados: number; motivo?: string }> {
  const vigentes = evaluar(await emisoresARevisar(prisma, ambientes), diaChile(ahora));
  const enviados = await prisma.avisoVencimiento.findMany();
  const claves = new Set(vigentes.map((v) => v.clave));
  const resueltos = enviados.filter((e) => !claves.has(e.clave)).map((e) => e.clave);
  if (resueltos.length > 0) {
    await prisma.avisoVencimiento.deleteMany({ where: { clave: { in: resueltos } } });
  }
  if (!hayQueAvisar(vigentes, enviados, ahora)) return { avisados: 0 };
  if (!correo.transporter || !correo.from) return { avisados: 0, motivo: 'sin SMTP' };
  const para = correo.para.length > 0 ? correo.para : [correo.from];
  await correo.transporter.sendMail({
    from: correo.from,
    to: para.join(', '),
    subject: asuntoAviso(vigentes),
    text: textoAviso(vigentes, correo.url),
  });
  await prisma.$transaction(
    vigentes.map((v) =>
      prisma.avisoVencimiento.upsert({
        where: { clave: v.clave },
        create: { clave: v.clave, nivel: v.nivel, enviadoEn: ahora },
        update: { nivel: v.nivel, enviadoEn: ahora },
      }),
    ),
  );
  return { avisados: vigentes.length };
}
