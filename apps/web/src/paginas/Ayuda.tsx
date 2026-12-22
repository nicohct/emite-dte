import { BookOpen, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SECCIONES, type Seccion } from '../ayuda/guia';
import { Markdown } from '../ayuda/markdown';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { cn } from '../ui/cn';

/** Capturas de la guía (`docs/capturas/guia/`), servidas por la aplicación. */
const ARCHIVOS = import.meta.glob('../../../../docs/capturas/guia/*.{png,jpg,jpeg,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;
const IMAGENES: Record<string, string> = Object.fromEntries(
  Object.entries(ARCHIVOS).map(([ruta, url]) => [ruta.replace(/^.*\/docs\//, ''), url]),
);

function coincide(s: Seccion, q: string): boolean {
  const t = q
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const en = (x: string) =>
    x
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .includes(t);
  return en(s.titulo) || en(s.contenido);
}

/**
 * Ayuda dentro de la aplicación: la guía de usuario por secciones. El botón «?» de cada pantalla
 * abre `/ayuda#seccion/subseccion`.
 */
export function Ayuda() {
  const { hash } = useLocation();
  const [seccionSlug, subSlug] = decodeURIComponent(hash.replace(/^#/, '')).split('/');
  const [busqueda, setBusqueda] = useState('');
  const seccion = SECCIONES.find((s) => s.slug === seccionSlug);
  const lista = useMemo(
    () => (busqueda.trim() ? SECCIONES.filter((s) => coincide(s, busqueda.trim())) : SECCIONES),
    [busqueda],
  );

  useEffect(() => {
    const id = subSlug && seccion ? `${seccion.slug}/${subSlug}` : null;
    const el = id ? document.getElementById(id) : null;
    if (el) el.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, [seccion, subSlug]);

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Ayuda"
        descripcion="Cómo usar cada pantalla de Emite DTE. El botón «?» de cada pantalla abre aquí la parte que le corresponde."
      />
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Secciones de la ayuda" className="grid content-start gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2 size-4 text-muted-foreground" />
            <Entrada
              className="pl-8"
              placeholder="Buscar en la ayuda…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              aria-label="Buscar en la ayuda"
            />
          </label>
          <ul className="grid gap-0.5">
            {lista.map((s) => (
              <li key={s.slug}>
                <Link
                  to={`/ayuda#${s.slug}`}
                  aria-current={s.slug === seccion?.slug ? 'page' : undefined}
                  className={cn(
                    'block rounded-md px-2 py-1.5 text-sm hover:bg-muted',
                    s.slug === seccion?.slug && 'bg-muted font-medium',
                  )}
                >
                  {s.titulo}
                </Link>
              </li>
            ))}
            {lista.length === 0 && (
              <li className="px-2 py-1.5 text-sm text-muted-foreground">Nada coincide.</li>
            )}
          </ul>
        </nav>
        <article className="min-w-0 rounded-lg border bg-card p-5">
          {seccion ? (
            <>
              <h2 className="mb-3 text-xl font-semibold">{seccion.titulo}</h2>
              <Markdown
                texto={seccion.contenido}
                prefijoId={`${seccion.slug}/`}
                imagenes={IMAGENES}
              />
            </>
          ) : (
            <div className="grid gap-4">
              <div className="flex items-center gap-2 text-lg font-semibold">
                <BookOpen className="size-5 text-primary" /> Guía de usuario
              </div>
              <p className="text-sm text-muted-foreground">
                Elija un tema a la izquierda. Los ejemplos usan una empresa ficticia, «Empresa de
                Prueba SpA».
              </p>
              <ul className="grid gap-3 sm:grid-cols-2">
                {SECCIONES.map((s) => (
                  <li key={s.slug}>
                    <Link
                      to={`/ayuda#${s.slug}`}
                      className="block rounded-md border p-3 hover:bg-muted"
                    >
                      <div className="font-medium">{s.titulo}</div>
                      {s.subsecciones.length > 0 && (
                        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {s.subsecciones.map((x) => x.titulo).join(' · ')}
                        </div>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
