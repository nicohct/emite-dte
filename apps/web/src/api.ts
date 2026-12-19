/** Cliente de la API (`/api/v1`, con proxy de Vite en desarrollo y mismo origen en producción). */

const BASE = '/api/v1';
/** Evento que avisa a la aplicación que la sesión ya no es válida (401): se vuelve al ingreso. */
export const EVENTO_SIN_SESION = 'emite:sin-sesion';

export class ErrorApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensaje: string,
    readonly detalles: string[] = [],
  ) {
    super(mensaje);
  }
}

// La sesión viaja en una cookie HttpOnly (mismo origen): el código no ve ni guarda credenciales.
function cabeceras(extra: Record<string, string> = {}): Record<string, string> {
  return extra;
}

async function errorDesde(r: Response): Promise<ErrorApi> {
  if (r.status === 401) window.dispatchEvent(new Event(EVENTO_SIN_SESION));
  const texto = await r.text();
  try {
    const cuerpo = JSON.parse(texto) as {
      error?: { code?: string; message?: string; details?: string[] } | string;
      message?: string | string[];
    };
    if (cuerpo.error && typeof cuerpo.error === 'object') {
      return new ErrorApi(
        r.status,
        cuerpo.error.code ?? 'ERROR',
        cuerpo.error.message ?? r.statusText,
        cuerpo.error.details ?? [],
      );
    }
    const mensaje = Array.isArray(cuerpo.message) ? cuerpo.message.join('; ') : cuerpo.message;
    return new ErrorApi(r.status, 'ERROR', mensaje ?? r.statusText);
  } catch {
    return new ErrorApi(r.status, 'ERROR', texto || r.statusText);
  }
}

export async function api<T>(
  metodo: string,
  ruta: string,
  cuerpo?: unknown,
  extra: Record<string, string> = {},
): Promise<T> {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: cabeceras({
      ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...extra,
    }),
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (!r.ok) throw await errorDesde(r);
  const texto = await r.text();
  return (texto ? JSON.parse(texto) : null) as T;
}

export const get = <T>(ruta: string) => api<T>('GET', ruta);
export const post = <T>(ruta: string, cuerpo?: unknown, extra?: Record<string, string>) =>
  api<T>('POST', ruta, cuerpo ?? {}, extra);

/**
 * Valor para `Idempotency-Key`. `crypto.randomUUID` sólo existe en contextos seguros (https o
 * localhost); en http dentro de la red local se arma con `getRandomValues`.
 */
export function claveIdempotencia(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export const patch = <T>(ruta: string, cuerpo: unknown, extra?: Record<string, string>) =>
  api<T>('PATCH', ruta, cuerpo, extra);

/** Texto (HTML de vistas previas) por GET o POST. */
export async function texto(ruta: string, cuerpo?: unknown): Promise<string> {
  const r = await fetch(BASE + ruta, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: cabeceras(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (!r.ok) throw await errorDesde(r);
  return r.text();
}

/** Descarga un archivo con la credencial (un enlace directo no lleva el header Authorization). */
export async function archivo(ruta: string, cuerpo?: unknown): Promise<Blob> {
  const r = await fetch(BASE + ruta, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: cabeceras(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (!r.ok) throw await errorDesde(r);
  return r.blob();
}

/** Guarda un blob con nombre (descarga) o lo abre en una pestaña nueva (PDF). */
export function entregar(blob: Blob, nombre: string, modo: 'descargar' | 'abrir'): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  if (modo === 'descargar') a.download = nombre;
  else a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Abre un archivo de la API en una pestaña nueva por su dirección (la sesión viaja en la cookie).
 * A diferencia de un blob, el visor de PDF propone al guardar el nombre que trae la ruta.
 */
export function abrirEnPestana(ruta: string): void {
  window.open(BASE + ruta, '_blank', 'noopener');
}

/**
 * Manda un PDF a la impresora: lo carga en un marco oculto y abre el diálogo de impresión del
 * navegador. Si el navegador no deja imprimir desde el marco, lo abre en una pestaña.
 */
export function imprimir(blob: Blob): void {
  const ID = 'marco-impresion';
  const anterior = document.getElementById(ID) as HTMLIFrameElement | null;
  if (anterior) {
    URL.revokeObjectURL(anterior.src);
    anterior.remove();
  }
  const url = URL.createObjectURL(blob);
  const marco = document.createElement('iframe');
  marco.id = ID;
  marco.title = 'Impresión';
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  marco.onload = () => {
    try {
      marco.contentWindow!.focus();
      marco.contentWindow!.print();
    } catch {
      window.open(url, '_blank', 'noopener');
    }
  };
  marco.src = url;
  // El marco queda hasta la próxima impresión: quitarlo antes cancela el diálogo en Firefox.
  document.body.appendChild(marco);
}

export function base64DesdeArchivo(f: File): Promise<string> {
  return f.arrayBuffer().then((buf) => {
    let binario = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binario);
  });
}

export function mensajeDeError(e: unknown): string {
  if (e instanceof ErrorApi) {
    return e.detalles.length > 0 ? `${e.message}: ${e.detalles.join('; ')}` : e.message;
  }
  return e instanceof Error ? e.message : String(e);
}
