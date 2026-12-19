import { z } from 'zod';

/**
 * Un archivo por petición (un XML o un ZIP): la pantalla los sube uno a uno, así un historial
 * largo no choca con el límite del cuerpo y el avance se ve archivo por archivo.
 */
export const esquemaImportacionDte = z.object({
  emisorId: z.string().uuid(),
  /** Nombre del archivo, para el informe. */
  nombre: z.string().trim().min(1).max(255),
  /** Bytes del archivo en base64: un DTE, un EnvioDTE o un ZIP con varios. */
  contenidoBase64: z.string().min(1).max(6_500_000),
  /** true: valida y cuenta sin escribir. */
  simular: z.boolean().default(false),
  /** true: crea o actualiza productos desde las líneas. */
  crearProductos: z.boolean().default(false),
  /** Origen de lo que no se reconozca por su ID: el sistema gratuito del SII se detecta solo. */
  origen: z.enum(['SISTEMA_ANTERIOR', 'SII_GRATUITO', 'otro']).default('SISTEMA_ANTERIOR'),
});

export type DatosImportacionDte = z.infer<typeof esquemaImportacionDte>;
