/**
 * Crea un usuario de la interfaz (el primer administrador de una instalación) o le restablece la
 * contraseña. Escribe directo en la base del .env: no necesita la API levantada.
 *
 *   pnpm --filter @emite-dte/api crear-usuario -- --email ana@empresa.cl --nombre "Ana Pérez" [--rol admin]
 *   pnpm --filter @emite-dte/api crear-usuario -- --email ana@empresa.cl --restablecer
 *
 * En producción va compilado en la imagen:
 *
 *   docker compose -p facturador-prod -f docker-compose.prod.yml run --rm app \
 *     node dist/cli/crear-usuario.js --email ana@empresa.cl --nombre "Ana Pérez"
 *
 * La contraseña es temporal: se muestra una vez y se pide cambiarla al entrar.
 */
import { obtenerPrisma } from '@emite-dte/database';
import { parseArgs } from 'node:util';
import { claveTemporal, hashClave } from '../auth/claves';

async function main(): Promise<void> {
  // pnpm reenvía el `--` literal de `pnpm … crear-usuario -- --email …`.
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {
      email: { type: 'string' },
      nombre: { type: 'string' },
      rol: { type: 'string', default: 'admin' },
      restablecer: { type: 'boolean', default: false },
    },
  });
  const email = values.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Falta --email válido');
  const rol = values.rol;
  if (rol !== 'admin' && rol !== 'emisor' && rol !== 'consulta') {
    throw new Error('--rol debe ser admin, emisor o consulta');
  }

  const prisma = obtenerPrisma();
  try {
    const clave = claveTemporal();
    const passwordHash = await hashClave(clave);
    const existente = await prisma.usuario.findUnique({ where: { email } });
    if (existente && !values.restablecer) {
      throw new Error(
        `Ya existe ${email}; use --restablecer para darle una contraseña temporal nueva`,
      );
    }
    if (existente) {
      await prisma.$transaction([
        prisma.usuario.update({
          where: { id: existente.id },
          data: {
            passwordHash,
            debeCambiarClave: true,
            intentosFallidos: 0,
            bloqueadoHasta: null,
            activo: true,
          },
        }),
        prisma.sesion.deleteMany({ where: { usuarioId: existente.id } }),
      ]);
      console.log(`Contraseña restablecida para ${email}.`);
    } else {
      if (!values.nombre?.trim()) throw new Error('Falta --nombre');
      await prisma.usuario.create({
        data: { email, nombre: values.nombre.trim(), rol, passwordHash, debeCambiarClave: true },
      });
      console.log(`Usuario ${email} creado con rol ${rol}.`);
    }
    console.log(`Contraseña temporal (se pide cambiarla al entrar): ${clave}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
