import { codigoSii, conceptoSii, esCodigoDeGrupo } from './clasificador';
import { balanceOchoColumnas, type FilaBalance, type SumaCuenta } from './informes';

/**
 * Reporte de la DJ 1847 (balance de 8 columnas, ADR-035). Puro: toma las sumas del año por
 * cuenta y los códigos SII efectivos de cada una, y devuelve cada cuenta con movimientos en su
 * nivel más detallado con su código del clasificador y su concepto, el total por código SII y las
 * cuentas a las que les falta algo para declararse. El sistema prepara el reporte; la declaración
 * la presenta la empresa en el SII.
 */

export interface CuentaDj extends SumaCuenta {
  sistema: string | null;
  codigoSii: string | null;
  conceptoSii: number | null;
}

export interface FilaDj1847 extends FilaBalance {
  codigoSii: string | null;
  conceptoSii: number | null;
}

export interface FaltanteDj1847 {
  id: string;
  codigo: string;
  nombre: string;
  motivo: string;
}

export interface TotalCodigoSii {
  codigoSii: string;
  nombre: string;
  deudor: number;
  acreedor: number;
}

export function reporteDj1847(cuentas: CuentaDj[]) {
  const balance = balanceOchoColumnas(cuentas);
  const porId = new Map(cuentas.map((c) => [c.id, c]));
  const filas: FilaDj1847[] = balance.filas.map((f) => {
    const c = porId.get(f.id)!;
    return { ...f, codigoSii: c.codigoSii, conceptoSii: c.conceptoSii };
  });
  const faltantes: FaltanteDj1847[] = [];
  const totales = new Map<string, TotalCodigoSii>();
  for (const f of filas) {
    const c = porId.get(f.id)!;
    // «Resultado del ejercicio» no se declara como cuenta: el balance lo calcula.
    if (c.sistema === 'resultado_ejercicio') continue;
    const motivo = !f.codigoSii
      ? 'Sin código SII'
      : esCodigoDeGrupo(f.codigoSii)
        ? `${f.codigoSii} agrupa cuentas: falta un código de detalle`
        : (f.tipo === 'ingreso' || f.tipo === 'gasto') && !f.conceptoSii
          ? 'Sin código de concepto'
          : null;
    if (motivo) faltantes.push({ id: f.id, codigo: f.codigo, nombre: f.nombre, motivo });
    if (!f.codigoSii) continue;
    const t = totales.get(f.codigoSii) ?? {
      codigoSii: f.codigoSii,
      nombre: codigoSii(f.codigoSii)?.nombre ?? f.codigoSii,
      deudor: 0,
      acreedor: 0,
    };
    t.deudor += f.deudor;
    t.acreedor += f.acreedor;
    totales.set(f.codigoSii, t);
  }
  return {
    filas,
    porCodigoSii: [...totales.values()].sort((a, b) => a.codigoSii.localeCompare(b.codigoSii)),
    faltantes,
    sumas: balance.sumas,
    resultado: balance.resultado,
    totales: balance.totales,
    cuadra: balance.cuadra,
    listo: faltantes.length === 0 && balance.cuadra,
  };
}

/** Nombre del concepto para el Excel. */
export const nombreConcepto = (c: number | null) => (c ? (conceptoSii(c)?.nombre ?? '') : '');
