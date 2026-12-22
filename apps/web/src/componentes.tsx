import { useEffect, useRef, useState, type ReactNode } from 'react';
import { base64DesdeArchivo, get, mensajeDeError, post } from './api';
import { ESTADOS, numero, pesos, rut } from './formato';
import { useCarga, useDiferido, useEmisor } from './hooks';
import type { Empresa, EstadoDte, Pagina, Producto, ResultadoImportacion } from './tipos';

export function Estado({ estado, detalle }: { estado: EstadoDte; detalle?: string | null }) {
  const e = ESTADOS[estado] ?? { texto: estado, clase: 'gris' };
  return (
    <span className={`insignia ${e.clase}`} title={detalle ?? undefined}>
      {e.texto}
    </span>
  );
}

export function Aviso({
  tipo = 'error',
  children,
}: {
  tipo?: 'error' | 'ok' | 'info' | 'alerta';
  children: ReactNode;
}) {
  if (!children) return null;
  return (
    <div className={`aviso ${tipo}`} role={tipo === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return <p className="tenue">{texto}</p>;
}

export function Modal({
  titulo,
  alCerrar,
  children,
  ancho,
}: {
  titulo: string;
  alCerrar: () => void;
  children: ReactNode;
  ancho?: number;
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && alCerrar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar]);
  return (
    <div className="velo" onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <div
        className="modal"
        role="dialog"
        aria-label={titulo}
        style={ancho ? { maxWidth: ancho } : undefined}
      >
        <div className="modal-cabecera">
          <h2>{titulo}</h2>
          <button className="boton-icono" onClick={alCerrar} aria-label="Cerrar">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Lista desplegable de sugerencias bajo un campo de texto, con teclado. */
function Autocompletar<T>({
  placeholder,
  buscar,
  render,
  alElegir,
  vacio,
  autoFocus,
  alCambiarTexto,
}: {
  placeholder: string;
  buscar: (q: string) => Promise<T[]>;
  render: (x: T) => ReactNode;
  alElegir: (x: T) => void;
  vacio?: ReactNode;
  autoFocus?: boolean;
  /** Lo escrito, para ofrecer crear lo que no se encontró con ese dato ya puesto. */
  alCambiarTexto?: (q: string) => void;
}) {
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const diferido = useDiferido(q, 250);
  const { datos, cargando } = useCarga(
    () => (abierto ? buscar(diferido) : Promise.resolve([] as T[])),
    [diferido, abierto],
  );
  const opciones = datos ?? [];
  const elegir = (x: T) => {
    alElegir(x);
    setQ('');
    setAbierto(false);
  };
  return (
    <div className="autocompletar">
      <input
        type="search"
        value={q}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQ(e.target.value);
          alCambiarTexto?.(e.target.value);
          setAbierto(true);
          setActivo(0);
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActivo((a) => Math.min(a + 1, opciones.length - 1));
          else if (e.key === 'ArrowUp') setActivo((a) => Math.max(a - 1, 0));
          else if (e.key === 'Enter' && opciones[activo]) {
            e.preventDefault();
            elegir(opciones[activo]);
          } else if (e.key === 'Escape') setAbierto(false);
        }}
      />
      {abierto && (
        <ul className="sugerencias">
          {opciones.map((x, i) => (
            <li
              key={i}
              className={i === activo ? 'activa' : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                elegir(x);
              }}
              onMouseEnter={() => setActivo(i)}
            >
              {render(x)}
            </li>
          ))}
          {!cargando && opciones.length === 0 && (
            <li className="tenue">{vacio ?? 'Sin resultados'}</li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Busca en el catálogo de empresas: clientes por omisión; todas para elegir un proveedor. */
export function BuscadorEmpresa({
  alElegir,
  autoFocus,
  proveedor = false,
  alCambiarTexto,
}: {
  alElegir: (e: Empresa) => void;
  autoFocus?: boolean;
  proveedor?: boolean;
  alCambiarTexto?: (q: string) => void;
}) {
  const { emisor } = useEmisor();
  return (
    <Autocompletar<Empresa>
      placeholder={`Buscar ${proveedor ? 'proveedor' : 'cliente'} por razón social o RUT…`}
      autoFocus={autoFocus}
      alCambiarTexto={alCambiarTexto}
      buscar={(q) =>
        // Sin texto, los clientes a quienes más se les emite van primero.
        get<Pagina<Empresa>>(
          `/empresas?emisorId=${emisor.id}&limit=12${proveedor ? '' : '&es_cliente=true'}${q ? `&q=${encodeURIComponent(q)}` : proveedor ? '' : '&orden=frecuentes'}`,
        ).then((p) => p.data)
      }
      render={(e) => (
        <>
          <strong>{e.razonSocial}</strong>{' '}
          <span className="tenue">{e.rut ? rut(e.rut) : e.idExtranjero}</span>
        </>
      )}
      alElegir={alElegir}
      vacio={`Sin coincidencias: cree el ${proveedor ? 'proveedor' : 'cliente'} con «Nuevo ${proveedor ? 'proveedor' : 'cliente'}»`}
    />
  );
}

export function BuscadorProducto({ alElegir }: { alElegir: (p: Producto) => void }) {
  const { emisor } = useEmisor();
  return (
    <Autocompletar<Producto>
      placeholder="Agregar producto del catálogo (código o nombre)…"
      buscar={(q) =>
        get<Pagina<Producto>>(
          `/productos?emisorId=${emisor.id}&limit=12${q ? `&q=${encodeURIComponent(q)}` : ''}`,
        ).then((p) => p.data)
      }
      render={(p) => (
        <>
          <span className="mono">{p.codigo}</span> {p.nombre}{' '}
          <span className="tenue">
            {pesos(p.precioNeto)} neto{p.exento ? ' · exento' : ''} · {numero(p.precioNeto)}/
            {p.unidad}
          </span>
          {p.controlaStock && (
            <span className={`insignia ${p.stock > 0 ? 'azul' : 'rojo'}`} title="Stock disponible">
              stock {numero(p.stock)}
            </span>
          )}
        </>
      )}
      alElegir={alElegir}
    />
  );
}

/** Importación CSV en dos pasos: simular (validar y contar) y luego importar. */
export function ImportadorCsv({
  ruta,
  ayuda,
  alTerminar,
  resumen,
}: {
  ruta: '/empresas/importar' | '/productos/importar' | '/inventario/importar' | '/gastos/importar';
  ayuda: ReactNode;
  alTerminar: () => void;
  /** Cómo contar lo nuevo y lo actualizado, si no son filas creadas y actualizadas. */
  resumen?: (r: ResultadoImportacion) => string;
}) {
  const { emisor } = useEmisor();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  const enviar = async (simular: boolean) => {
    if (!archivo) return;
    setOcupado(true);
    setError(null);
    try {
      const csvBase64 = await base64DesdeArchivo(archivo);
      const r = await post<ResultadoImportacion>(ruta, { emisorId: emisor.id, csvBase64, simular });
      setResultado(r);
      if (!simular) alTerminar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <div className="tenue">{ayuda}</div>
      <input
        ref={entrada}
        type="file"
        accept=".csv,text/csv,text/plain"
        onChange={(e) => {
          setArchivo(e.target.files?.[0] ?? null);
          setResultado(null);
        }}
      />
      <div className="acciones">
        <button disabled={!archivo || ocupado} onClick={() => void enviar(true)}>
          Revisar archivo
        </button>
        <button
          className="primario"
          disabled={!archivo || ocupado || !resultado?.simulado}
          onClick={() => void enviar(false)}
        >
          Importar
        </button>
      </div>
      <Aviso>{error}</Aviso>
      {resultado && (
        <Aviso tipo={resultado.errores.length > 0 ? 'alerta' : 'ok'}>
          {resultado.simulado ? 'Revisión: ' : 'Importado: '}
          {resultado.filas} filas ·{' '}
          {resumen
            ? resumen(resultado)
            : `${resultado.creadas} nuevas · ${resultado.actualizadas} actualizadas`}
          {resultado.fusionadas ? ` · ${resultado.fusionadas} fusionadas` : ''} ·{' '}
          {resultado.errores.length} con error
          {resultado.errores.length > 0 && (
            <ul>
              {resultado.errores.slice(0, 50).map((e) => (
                <li key={e.fila}>
                  Línea {e.fila}: {e.mensaje}
                </li>
              ))}
            </ul>
          )}
          {resultado.simulado && <div>Si está conforme, presione «Importar».</div>}
        </Aviso>
      )}
    </div>
  );
}

export function Campo({
  etiqueta,
  children,
  ayuda,
  ancho,
}: {
  etiqueta: string;
  children: ReactNode;
  ayuda?: ReactNode;
  ancho?: 'corto' | 'medio' | 'largo';
}) {
  return (
    <label className={`campo ${ancho ?? ''}`}>
      <span>{etiqueta}</span>
      {children}
      {ayuda && <small className="tenue">{ayuda}</small>}
    </label>
  );
}

/**
 * Interruptor de encendido y apagado: una palanca con el estado escrito al lado («Encendida» o
 * «Apagada»), más clara que una casilla. Es un botón con rol `switch`: se opera con el teclado y
 * el lector de pantalla lo anuncia como interruptor.
 */
export function Interruptor({
  etiqueta,
  encendido,
  alCambiar,
  textoEncendido = 'Encendida',
  textoApagado = 'Apagada',
  deshabilitado = false,
}: {
  etiqueta: string;
  encendido: boolean;
  alCambiar: (encendido: boolean) => void;
  textoEncendido?: string;
  textoApagado?: string;
  deshabilitado?: boolean;
}) {
  return (
    <div className="palanca-campo">
      <span>{etiqueta}</span>
      <button
        type="button"
        role="switch"
        aria-checked={encendido}
        aria-label={`${etiqueta}: ${encendido ? textoEncendido : textoApagado}`}
        className={`palanca${encendido ? ' encendida' : ''}`}
        disabled={deshabilitado}
        onClick={() => alCambiar(!encendido)}
      >
        <span className="palanca-pista" aria-hidden="true">
          <span className="palanca-boton" />
        </span>
        <span className="palanca-estado">{encendido ? textoEncendido : textoApagado}</span>
      </button>
    </div>
  );
}
