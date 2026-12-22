import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { mensajeDeError } from './api';
import type { Permiso } from '@emite-dte/shared';
import type { Emisor, Yo } from './tipos';

export interface Carga<T> {
  datos: T | undefined;
  error: string | null;
  cargando: boolean;
  recargar: () => void;
}

/** Carga asíncrona atada a dependencias; ignora respuestas viejas si las dependencias cambian. */
export function useCarga<T>(fn: () => Promise<T>, deps: unknown[]): Carga<T> {
  const [datos, setDatos] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let vigente = true;
    setCargando(true);
    fn()
      .then((d) => {
        if (vigente) {
          setDatos(d);
          setError(null);
        }
      })
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [...deps, version]);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);
  return { datos, error, cargando, recargar };
}

/** Valor que se estabiliza tras `ms` sin cambios (búsquedas mientras se escribe). */
export function useDiferido<T>(valor: T, ms = 300): T {
  const [diferido, setDiferido] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setDiferido(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return diferido;
}

/** Repite `fn` cada `ms` mientras `activo`. */
export function useIntervalo(fn: () => void, ms: number, activo: boolean): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!activo) return;
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [ms, activo]);
}

export interface ContextoEmisor {
  emisor: Emisor;
  emisores: Emisor[];
  elegir: (id: string) => void;
}

export const EmisorContexto = createContext<ContextoEmisor | null>(null);

export function useEmisor(): ContextoEmisor {
  const ctx = useContext(EmisorContexto);
  if (!ctx) throw new Error('useEmisor fuera de EmisorContexto');
  return ctx;
}

export interface ContextoSesion {
  yo: Yo;
  /** true si la sesión tiene el alcance (un admin los tiene todos). */
  puede: (
    alcance: 'admin' | 'dte:leer' | 'dte:emitir' | 'catalogo:leer' | 'catalogo:escribir',
  ) => boolean;
  /** true si su rol tiene alguno de los permisos «área:acción» (ADR-033). */
  tiene: (...permisos: Permiso[]) => boolean;
  cerrarSesion: () => void;
}

export const SesionContexto = createContext<ContextoSesion | null>(null);

export function useSesion(): ContextoSesion {
  const ctx = useContext(SesionContexto);
  if (!ctx) throw new Error('useSesion fuera de SesionContexto');
  return ctx;
}
