import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Aviso } from '../componentes';
import { useSesion } from '../hooks';

const PANEL = '/api/v1/conector/panel/';

/** Página del panel dentro del panel (`?p=productos?q=x`): sólo rutas relativas, sin subir. */
function inicial(p: string | null): string {
  return p && !p.startsWith('/') && !p.includes('..') && !p.includes('//') ? p : '';
}

/**
 * Sección «Conector» (ADR-031): el panel lo dibuja el conector; aquí sólo se enmarca en un iframe
 * del mismo origen (el panel trae `frame-ancestors 'self'`) que la API reenvía por la red interna.
 */
export function Conector() {
  const { yo } = useSesion();
  const [params, setParams] = useSearchParams();
  const [src, setSrc] = useState(() => PANEL + inicial(params.get('p')));
  const [error, setError] = useState<string | null>(null);
  const marco = useRef<HTMLIFrameElement>(null);

  if (!yo.conector) {
    return (
      <Aviso tipo="info">
        No hay conector configurado. Se enciende con <code>CONECTOR_URL</code> en el entorno de la
        API.
      </Aviso>
    );
  }

  // Al cargar cada página del panel: si la API respondió con un error (502 del reenvío), se
  // muestra el aviso; si no, la página interna queda en la URL para recargar o compartir.
  const alCargar = () => {
    const doc = marco.current?.contentDocument;
    if (!doc) return;
    if (doc.contentType === 'application/json') {
      let mensaje = 'El conector respondió con un error.';
      try {
        const cuerpo = JSON.parse(doc.body.innerText) as { error?: { message?: string } };
        mensaje = cuerpo.error?.message ?? mensaje;
      } catch {
        // no era el error de la API: se deja el mensaje genérico
      }
      setError(mensaje);
      return;
    }
    setError(null);
    const { pathname, search } = doc.location;
    if (!pathname.startsWith(PANEL)) return;
    const p = pathname.slice(PANEL.length) + search;
    if (p !== (params.get('p') ?? '')) setParams(p ? { p } : {}, { replace: true });
  };

  return (
    <div className="pagina-conector">
      {error && (
        <Aviso>
          {error}{' '}
          <button
            className="enlace"
            onClick={() => {
              setError(null);
              setSrc(`${PANEL}${inicial(params.get('p'))}`);
              marco.current?.contentWindow?.location.reload();
            }}
          >
            Reintentar
          </button>
        </Aviso>
      )}
      <iframe ref={marco} src={src} title="Panel del conector" onLoad={alCargar} hidden={!!error} />
    </div>
  );
}
