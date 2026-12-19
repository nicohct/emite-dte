import Anthropic from '@anthropic-ai/sdk';
import type { ProveedorIa } from '@emite-dte/database';

/** Con qué entra una función al proveedor: la clave descifrada y, en Anthropic, su workspace. */
export interface AccesoIa {
  proveedor: ProveedorIa;
  clave: string;
  workspaceId: string | null;
}

const TIMEOUT_VERIFICACION_MS = 20_000;

/** Cliente de Anthropic para una función. Una key de usuario (`sk-ant-usr-…`) no trae workspace. */
export function clienteAnthropic(acceso: AccesoIa, timeoutMs = 90_000): Anthropic {
  return new Anthropic({
    apiKey: acceso.clave,
    ...(acceso.workspaceId
      ? { defaultHeaders: { 'anthropic-workspace-id': acceso.workspaceId } }
      : {}),
    timeout: timeoutMs,
    maxRetries: 1,
  });
}

export interface Verificacion {
  ok: boolean;
  mensaje: string;
  /** Algunos modelos que el proveedor lista con esa clave, para confirmar que sirve. */
  modelos: string[];
}

/**
 * Comprueba una clave con la llamada más barata del proveedor: listar modelos. No gasta tokens.
 * La clave viaja sólo en el header, nunca en la URL.
 */
export async function verificarAcceso(acceso: AccesoIa): Promise<Verificacion> {
  try {
    const modelos = await listarModelos(acceso);
    return {
      ok: true,
      mensaje: `Clave aceptada: ${modelos.length} modelos disponibles`,
      modelos: modelos.slice(0, 8),
    };
  } catch (error) {
    return { ok: false, mensaje: describirError(error), modelos: [] };
  }
}

async function listarModelos(acceso: AccesoIa): Promise<string[]> {
  switch (acceso.proveedor) {
    case 'anthropic': {
      const cliente = clienteAnthropic(acceso, TIMEOUT_VERIFICACION_MS);
      const pagina = await cliente.models.list({ limit: 50 });
      return pagina.data.map((m) => m.id);
    }
    case 'openai': {
      const r = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${acceso.clave}` },
        signal: AbortSignal.timeout(TIMEOUT_VERIFICACION_MS),
      });
      await exigirOk(r);
      const cuerpo = (await r.json()) as { data?: Array<{ id: string }> };
      return (cuerpo.data ?? []).map((m) => m.id);
    }
    case 'google': {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': acceso.clave },
        signal: AbortSignal.timeout(TIMEOUT_VERIFICACION_MS),
      });
      await exigirOk(r);
      const cuerpo = (await r.json()) as { models?: Array<{ name: string }> };
      return (cuerpo.models ?? []).map((m) => m.name.replace(/^models\//, ''));
    }
  }
}

async function exigirOk(r: Response): Promise<void> {
  if (r.ok) return;
  const texto = (await r.text().catch(() => '')).slice(0, 200);
  throw new Error(`El proveedor respondió ${r.status}${texto ? `: ${texto}` : ''}`);
}

/**
 * Como `describirError`, para quien usa una función de IA y no está en la pantalla de claves: si
 * el proveedor rechazó la clave, dice dónde se cambia en vez de mostrar su respuesta cruda.
 */
export function describirErrorDeUso(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError)
    return 'el proveedor rechazó la clave de IA (401): guarde una vigente en «Inteligencia artificial»';
  if (error instanceof Anthropic.PermissionDeniedError)
    return 'la clave de IA no tiene permiso (403): revísela en «Inteligencia artificial»';
  return describirError(error);
}

/** Texto corto y sin secretos para el usuario. */
export function describirError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return 'El proveedor rechazó la clave (401)';
  if (error instanceof Anthropic.PermissionDeniedError)
    return 'La clave no tiene permiso para esto (403): revise el workspace';
  if (error instanceof Anthropic.RateLimitError) return 'El proveedor pidió esperar (429)';
  if (error instanceof Anthropic.APIError)
    return `El proveedor respondió ${error.status}: ${error.message}`;
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError')
      return 'El proveedor no respondió a tiempo';
    return error.message.slice(0, 200);
  }
  return String(error).slice(0, 200);
}
