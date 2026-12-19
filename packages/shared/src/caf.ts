/**
 * Vigencia de un CAF ante el SII: rechaza todo DTE firmado más de 6 meses después de la fecha de
 * autorización del CAF (rechazo CAF-3-517, «CAF Vencido», vigente desde el 01-07-2018). Un CAF
 * así no sirve aunque le queden folios: hay que pedir uno nuevo y anular los folios sobrantes.
 */
export const MESES_VIGENCIA_CAF = 6;

/** Último día en que un CAF autorizado en `fechaAutorizacion` (AAAA-MM-DD o Date) sirve para firmar. */
export function vencimientoCaf(fechaAutorizacion: string | Date): Date {
  const base =
    typeof fechaAutorizacion === 'string'
      ? new Date(`${fechaAutorizacion.slice(0, 10)}T00:00:00Z`)
      : new Date(
          Date.UTC(
            fechaAutorizacion.getUTCFullYear(),
            fechaAutorizacion.getUTCMonth(),
            fechaAutorizacion.getUTCDate(),
          ),
        );
  const dia = base.getUTCDate();
  const fin = new Date(base);
  fin.setUTCDate(1);
  fin.setUTCMonth(fin.getUTCMonth() + MESES_VIGENCIA_CAF);
  // Si el mes de destino es más corto (31-08 → 28-02), se queda en su último día.
  const ultimoDia = new Date(Date.UTC(fin.getUTCFullYear(), fin.getUTCMonth() + 1, 0)).getUTCDate();
  fin.setUTCDate(Math.min(dia, ultimoDia));
  return fin;
}

/** `hoy` en AAAA-MM-DD (fecha de Chile): true si un DTE firmado hoy con este CAF aún lo acepta el SII. */
export function cafVigente(fechaAutorizacion: string | Date, hoy: string): boolean {
  return Date.parse(`${hoy.slice(0, 10)}T00:00:00Z`) <= vencimientoCaf(fechaAutorizacion).getTime();
}
