const ZONA_CHILE = 'America/Santiago';

function partes(fecha: Date): Record<string, string> {
  const formato = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_CHILE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const resultado: Record<string, string> = {};
  for (const parte of formato.formatToParts(fecha)) {
    resultado[parte.type] = parte.value;
  }
  // Intl puede devolver "24" para medianoche en algunas versiones de Node.
  if (resultado.hour === '24') resultado.hour = '00';
  return resultado;
}

/** Fecha en hora de Chile con formato del SII: AAAA-MM-DD. */
export function fechaChile(fecha: Date = new Date()): string {
  const p = partes(fecha);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Timestamp en hora de Chile con formato del SII: AAAA-MM-DDTHH:MM:SS (sin zona). */
export function timestampChile(fecha: Date = new Date()): string {
  const p = partes(fecha);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function esFechaSii(valor: string): boolean {
  return FORMATO_FECHA.test(valor) && !Number.isNaN(Date.parse(`${valor}T00:00:00`));
}
