import texto from '../../../../docs/guia-de-usuario.md?raw';

/**
 * La guía de usuario vive en `docs/guia-de-usuario.md` (una sola fuente para el repositorio y la
 * aplicación). Aquí se parte en secciones (`##`) y subsecciones (`###`) para la página de Ayuda y
 * para el botón «?» de cada pantalla.
 */

export interface Subseccion {
  slug: string;
  titulo: string;
}

export interface Seccion {
  slug: string;
  titulo: string;
  /** Markdown de la sección, sin su título. */
  contenido: string;
  subsecciones: Subseccion[];
}

/** Secciones de trabajo interno que no se muestran dentro de la aplicación. */
const OCULTAS = new Set(['notas-de-revision']);

/** «Ventas: emitir documentos» → «ventas-emitir-documentos». */
export function slug(titulo: string): string {
  return titulo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function partirGuia(md: string): Seccion[] {
  const secciones: Seccion[] = [];
  let actual: { slug: string; titulo: string; lineas: string[]; subs: Subseccion[] } | null = null;
  const cerrar = () => {
    if (actual && !OCULTAS.has(actual.slug)) {
      secciones.push({
        slug: actual.slug,
        titulo: actual.titulo,
        contenido: actual.lineas.join('\n').trim(),
        subsecciones: actual.subs,
      });
    }
  };
  for (const linea of md.replace(/\r\n/g, '\n').split('\n')) {
    const h2 = /^## (.+)$/.exec(linea);
    if (h2) {
      cerrar();
      const titulo = h2[1]!.trim();
      actual = { slug: slug(titulo), titulo, lineas: [], subs: [] };
      continue;
    }
    if (!actual) continue; // título del documento y lo que va antes de la primera sección
    const h3 = /^### (.+)$/.exec(linea);
    if (h3) {
      const titulo = h3[1]!.trim();
      actual.subs.push({ slug: slug(titulo), titulo });
    }
    actual.lineas.push(linea);
  }
  cerrar();
  return secciones;
}

export const SECCIONES: Seccion[] = partirGuia(texto);

/** Ancla de una subsección: `#seccion/subseccion`. */
export function ancla(seccion: string, sub?: string): string {
  return sub ? `${seccion}/${sub}` : seccion;
}

export function buscarSeccion(slugSeccion: string): Seccion | undefined {
  return SECCIONES.find((s) => s.slug === slugSeccion);
}
