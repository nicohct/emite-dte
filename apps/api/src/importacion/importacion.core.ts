import { createHash } from 'node:crypto';
import type { Ambiente } from '@emite-dte/database';
import { unzipSync } from 'fflate';

/** Facturas, notas y guías. Las boletas vienen en otro sobre (EnvioBOLETA) y no se importan aquí. */
export const TIPOS_IMPORTABLES = [33, 34, 52, 56, 61];

/** Límites de un ZIP: un XML exportado pesa unos 10 KB por documento. */
export const LIMITES_ZIP = { entradas: 2000, porArchivo: 5_000_000, total: 100_000_000 };

export interface ArchivoEntrada {
  nombre: string;
  contenido: Buffer;
}

/**
 * Regla de ambiente del historial (ADR-016). El documento conserva el ambiente de su CAF; una
 * instalación de certificación o de producción sólo recibe documentos de su propio ambiente. En
 * desarrollo (`AMBIENTE=dev`) se admite la mezcla para probar con muestras reales.
 */
export function decidirAmbiente(
  documento: Ambiente | null,
  emisor: Ambiente,
  instalacion: 'dev' | 'certificacion' | 'produccion',
): { error?: string; advertencia?: string } {
  if (!documento) return { error: 'No se pudo leer el ambiente del CAF del timbre' };
  if (documento === emisor) return {};
  const nombre = (a: Ambiente) => (a === 'produccion' ? 'producción' : 'certificación');
  if (instalacion === 'dev') {
    return {
      advertencia: `Documento de ${nombre(documento)} en un emisor de ${nombre(emisor)}: sólo se admite en desarrollo y queda marcado como de ${nombre(documento)}`,
    };
  }
  return {
    error: `El documento es de ${nombre(documento)} y el emisor está en ${nombre(emisor)}: certificación y producción no comparten base (impórtelo en la instalación de ${nombre(documento)})`,
  };
}

/**
 * Código para un producto creado desde una línea sin `CdgItem` (hay sistemas que no lo escriben): el nombre
 * en mayúsculas, sin tildes y con guiones. Si no cabe en 35 caracteres se acorta y se le agrega una
 * huella del nombre completo, para que dos nombres largos parecidos no choquen.
 */
export function codigoProductoDesdeNombre(nombre: string): string {
  const limpio = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const huella = createHash('sha1').update(nombre.trim().toUpperCase()).digest('hex').slice(0, 6);
  if (!limpio) return `ITEM-${huella.toUpperCase()}`;
  if (limpio.length <= 35) return limpio;
  return `${limpio.slice(0, 28).replace(/-+$/, '')}-${huella.toUpperCase()}`;
}

/**
 * Un archivo subido: un XML, o un ZIP con XML (sin carpetas anidadas de ZIP). Las entradas que no
 * terminan en .xml y las carpetas de metadatos de macOS se ignoran.
 */
export function expandirArchivo(
  nombre: string,
  contenido: Buffer,
): { archivos: ArchivoEntrada[]; errores: Array<{ archivo: string; mensaje: string }> } {
  const esZip = contenido.length >= 4 && contenido.readUInt32LE(0) === 0x04034b50;
  if (!esZip) return { archivos: [{ nombre, contenido }], errores: [] };

  const errores: Array<{ archivo: string; mensaje: string }> = [];
  let entradas = 0;
  let total = 0;
  let extraidos: Record<string, Uint8Array>;
  try {
    extraidos = unzipSync(new Uint8Array(contenido), {
      filter: (f) => {
        if (f.name.endsWith('/') || f.name.startsWith('__MACOSX/')) return false;
        if (!/\.xml$/i.test(f.name)) {
          errores.push({ archivo: `${nombre}/${f.name}`, mensaje: 'No es un XML; se omite' });
          return false;
        }
        entradas += 1;
        total += f.originalSize;
        if (entradas > LIMITES_ZIP.entradas) {
          throw new Error(`El ZIP tiene más de ${LIMITES_ZIP.entradas} archivos`);
        }
        if (f.originalSize > LIMITES_ZIP.porArchivo || total > LIMITES_ZIP.total) {
          throw new Error('El ZIP descomprimido es demasiado grande');
        }
        if (f.compression !== 0 && f.compression !== 8) {
          throw new Error(`Compresión no admitida en ${f.name}`);
        }
        return true;
      },
    });
  } catch (error) {
    return {
      archivos: [],
      errores: [
        {
          archivo: nombre,
          mensaje: `ZIP ilegible: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
  const archivos = Object.entries(extraidos)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([entrada, bytes]) => ({ nombre: `${nombre}/${entrada}`, contenido: Buffer.from(bytes) }));
  return { archivos, errores };
}
