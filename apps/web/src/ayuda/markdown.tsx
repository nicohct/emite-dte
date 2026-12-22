import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { slug } from './guia';

/**
 * Lector mínimo del Markdown de la guía: títulos, párrafos, listas, tareas, tablas, negrita,
 * código y enlaces. Arma elementos de React (nunca HTML crudo), así que un texto de la guía no
 * puede inyectar nada en la página.
 */

export type Bloque =
  | { tipo: 'titulo'; nivel: 3 | 4; texto: string; id: string }
  | { tipo: 'parrafo'; texto: string }
  | { tipo: 'lista'; ordenada: boolean; items: string[] }
  | { tipo: 'tabla'; cabecera: string[]; filas: string[][] }
  | { tipo: 'imagen'; alt: string; ruta: string };

const celdas = (linea: string) =>
  linea
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export function bloques(md: string): Bloque[] {
  const lineas = md.replace(/\r\n/g, '\n').split('\n');
  const salida: Bloque[] = [];
  let i = 0;
  while (i < lineas.length) {
    const linea = lineas[i]!;
    if (!linea.trim()) {
      i++;
      continue;
    }
    const titulo = /^(###|####) (.+)$/.exec(linea);
    if (titulo) {
      const texto = titulo[2]!.trim();
      salida.push({ tipo: 'titulo', nivel: titulo[1] === '###' ? 3 : 4, texto, id: slug(texto) });
      i++;
      continue;
    }
    const imagen = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(linea);
    if (imagen) {
      salida.push({ tipo: 'imagen', alt: imagen[1]!, ruta: imagen[2]! });
      i++;
      continue;
    }
    if (linea.trim().startsWith('|')) {
      const filas: string[][] = [];
      while (i < lineas.length && lineas[i]!.trim().startsWith('|')) {
        const fila = celdas(lineas[i]!);
        if (!fila.every((c) => /^:?-+:?$/.test(c))) filas.push(fila);
        i++;
      }
      salida.push({ tipo: 'tabla', cabecera: filas[0] ?? [], filas: filas.slice(1) });
      continue;
    }
    const item = /^(\s*)(?:[-*]|\d+\.) /;
    if (item.test(linea)) {
      const ordenada = /^\s*\d+\. /.test(linea);
      const items: string[] = [];
      while (i < lineas.length && lineas[i]!.trim()) {
        const l = lineas[i]!;
        if (item.test(l) && !/^\s{2,}/.test(l)) {
          items.push(l.replace(item, '').replace(/^\[[ xX]\] /, ''));
        } else if (items.length) {
          items[items.length - 1] += ` ${l.trim().replace(/^(?:[-*]|\d+\.) /, '')}`;
        }
        i++;
      }
      salida.push({ tipo: 'lista', ordenada, items });
      continue;
    }
    const parrafo: string[] = [];
    while (
      i < lineas.length &&
      lineas[i]!.trim() &&
      !/^(###|####) /.test(lineas[i]!) &&
      !lineas[i]!.trim().startsWith('|') &&
      !item.test(lineas[i]!)
    ) {
      parrafo.push(lineas[i]!.trim());
      i++;
    }
    salida.push({ tipo: 'parrafo', texto: parrafo.join(' ') });
  }
  return salida;
}

/** Negrita, código y enlaces dentro de una línea. */
export function enLinea(texto: string): ReactNode[] {
  const nodos: ReactNode[] = [];
  const patron = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let desde = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = patron.exec(texto))) {
    if (m.index > desde) nodos.push(texto.slice(desde, m.index));
    if (m[1] !== undefined) nodos.push(<strong key={n++}>{m[1]}</strong>);
    else if (m[2] !== undefined)
      nodos.push(
        <code key={n++} className="rounded bg-muted px-1 text-[0.9em]">
          {m[2]}
        </code>,
      );
    else {
      const href = m[4]!;
      if (href.startsWith('/') || href.startsWith('#')) {
        nodos.push(
          <Link key={n++} to={href} className="text-primary underline">
            {m[3]}
          </Link>,
        );
      } else if (/^https:\/\//.test(href)) {
        nodos.push(
          <a
            key={n++}
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="text-primary underline"
          >
            {m[3]}
          </a>,
        );
      } else nodos.push(m[3]);
    }
    desde = patron.lastIndex;
  }
  if (desde < texto.length) nodos.push(texto.slice(desde));
  return nodos;
}

export function Markdown({
  texto,
  prefijoId = '',
  imagenes = {},
}: {
  texto: string;
  /** Se antepone al id de cada título, para anclas del tipo `seccion/subseccion`. */
  prefijoId?: string;
  /** Ruta de la imagen en la guía → URL servida por la aplicación. */
  imagenes?: Record<string, string>;
}) {
  return (
    <div className="grid gap-3 text-sm leading-relaxed">
      {bloques(texto).map((b, i) => {
        switch (b.tipo) {
          case 'titulo':
            return b.nivel === 3 ? (
              <h3
                key={i}
                id={`${prefijoId}${b.id}`}
                className="mt-4 scroll-mt-20 text-base font-semibold"
              >
                {b.texto}
              </h3>
            ) : (
              <h4 key={i} id={`${prefijoId}${b.id}`} className="mt-2 scroll-mt-20 font-semibold">
                {b.texto}
              </h4>
            );
          case 'parrafo':
            return <p key={i}>{enLinea(b.texto)}</p>;
          case 'lista': {
            const Lista = b.ordenada ? 'ol' : 'ul';
            return (
              <Lista
                key={i}
                className={
                  b.ordenada ? 'grid list-decimal gap-1 pl-5' : 'grid list-disc gap-1 pl-5'
                }
              >
                {b.items.map((it, j) => (
                  <li key={j}>{enLinea(it)}</li>
                ))}
              </Lista>
            );
          }
          case 'tabla':
            return (
              <div key={i} className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      {b.cabecera.map((c, j) => (
                        <th key={j} className="px-3 py-2 font-medium">
                          {enLinea(c)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.filas.map((f, j) => (
                      <tr key={j} className="border-t align-top">
                        {f.map((c, k) => (
                          <td key={k} className="px-3 py-2">
                            {enLinea(c)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'imagen': {
            const url = imagenes[b.ruta];
            if (!url) return null;
            return (
              <figure key={i} className="grid gap-1">
                <img
                  src={url}
                  alt={b.alt}
                  loading="lazy"
                  className="max-w-full rounded-md border shadow-xs"
                />
                {b.alt && (
                  <figcaption className="text-xs text-muted-foreground">{b.alt}</figcaption>
                )}
              </figure>
            );
          }
        }
      })}
    </div>
  );
}
