import { BadRequestException } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';

/** Valida un cuerpo con zod y responde 400 con el formato de error de la API. */
export function validar<S extends ZodTypeAny>(esquema: S, datos: unknown): z.output<S> {
  const resultado = esquema.safeParse(datos);
  if (!resultado.success) {
    throw new BadRequestException({
      error: {
        code: 'VALIDACION',
        message: 'Datos inválidos',
        details: resultado.error.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`),
      },
    });
  }
  return resultado.data as z.output<S>;
}
