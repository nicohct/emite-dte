import type { ResumenRegistroSii } from '@emite-dte/dte-core';
import type { TotalesTipo } from './iva';

const numero = (fila: Record<string, unknown>, ...claves: string[]): number => {
  for (const k of claves) {
    const v = fila[k];
    if (v === null || v === undefined || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return Math.round(n);
  }
  return 0;
};

/**
 * Lleva el resumen oficial del RCV (`getResumen` de consdcvinternetui, campos `rsmn*`) a totales
 * por tipo de documento con nombres propios. Los nombres de campo del SII se admiten con sus
 * variantes conocidas.
 */
export function normalizarResumenSii(r: ResumenRegistroSii): TotalesTipo[] {
  return r.resumen
    .map((fila) => {
      const t: TotalesTipo = {
        tipoDte: numero(fila, 'rsmnTipoDocInteger', 'dcvTipoDoc', 'tipoDoc'),
        documentos: numero(fila, 'rsmnTotDoc', 'totDoc'),
        montoExento: numero(fila, 'rsmnMntExe', 'mntExe'),
        montoNeto: numero(fila, 'rsmnMntNeto', 'mntNeto'),
        iva: numero(fila, 'rsmnMntIVA', 'mntIVA'),
        ivaNoRecuperable: numero(fila, 'rsmnMntIVANoRec', 'mntIVANoRec'),
        ivaUsoComun: numero(fila, 'rsmnIVAUsoComun', 'ivaUsoComun'),
        ivaActivoFijo: numero(fila, 'rsmnMntIVAActivoFijo', 'ivaActivoFijo'),
        montoTotal: numero(fila, 'rsmnMntTotal', 'mntTotal'),
      };
      const nombre = fila.dcvNombreTipoDoc ?? fila.nombreTipoDoc;
      if (typeof nombre === 'string' && nombre) t.nombre = nombre;
      return t;
    })
    .filter((t) => t.tipoDte > 0)
    .sort((a, b) => a.tipoDte - b.tipoDte);
}
