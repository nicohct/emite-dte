import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import type { ApiKey } from '@emite-dte/database';
import { z } from 'zod';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { EmisoresService } from '../emisores/emisores.service';
import { nuevaApiKey } from './claves';
import { ALCANCES_API_KEY, exigirEmisor, principalActual } from './contexto';
import { Permiso } from './decoradores';
import { PERMISOS_API_KEY } from './permisos';
import { administradorActual, exigirPuedeDar } from './escalada';
import type { Permiso as NombrePermiso } from '@emite-dte/shared';

export const esquemaApiKey = z.object({
  /** Sistema que la usa: "CRM", "Tienda web"… */
  nombre: z.string().trim().min(1).max(80),
  /**
   * Alcances antiguos (`dte:leer`…) o permisos de la matriz (`ventas:ver`…, ADR-033), salvo los de
   * administración. Se pueden mezclar.
   */
  alcances: z
    .array(
      z.union([
        z.enum(ALCANCES_API_KEY),
        z.enum(PERMISOS_API_KEY as [NombrePermiso, ...NombrePermiso[]]),
      ]),
    )
    .min(1)
    .transform((a) => [...new Set(a)]),
});

export type ApiKeyPublica = Omit<ApiKey, 'keyHash'>;

function publica(k: ApiKey): ApiKeyPublica {
  const { keyHash: _hash, ...resto } = k;
  return resto;
}

/** API keys por emisor (sólo administradores). La clave completa se entrega una vez al crearla. */
@Injectable()
export class ApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
  ) {}

  async listar(emisorId: string): Promise<ApiKeyPublica[]> {
    await this.emisores.obtener(emisorId);
    const filas = await this.prisma.cliente.apiKey.findMany({
      where: { emisorId },
      orderBy: [{ activo: 'desc' }, { createdAt: 'desc' }],
    });
    return filas.map(publica);
  }

  async crear(
    emisorId: string,
    datos: z.infer<typeof esquemaApiKey>,
  ): Promise<{ apiKey: ApiKeyPublica; clave: string }> {
    await this.emisores.obtener(emisorId);
    // Regla de no escalar: la clave no lleva permisos que quien la crea no tiene. Los alcances
    // antiguos (`dte:emitir`…) hoy abren también rutas de compras y finanzas: sólo un Administrador.
    const admin = administradorActual();
    const antiguos = datos.alcances.some((a) =>
      (ALCANCES_API_KEY as readonly string[]).includes(a),
    );
    if (antiguos && !admin.concesion.todo) {
      throw new ForbiddenException({
        error: {
          code: 'SIN_PERMISO_PARA_DAR',
          message:
            'Sólo un Administrador puede crear claves con alcances antiguos; use permisos por área',
        },
      });
    }
    exigirPuedeDar(admin, { todo: false, permisos: datos.alcances });
    const { clave, prefijo, hash } = nuevaApiKey();
    const yo = principalActual();
    const creada = await this.prisma.cliente.$transaction(async (tx) => {
      const k = await tx.apiKey.create({
        data: {
          emisorId,
          nombre: datos.nombre,
          alcances: datos.alcances,
          prefijo,
          keyHash: hash,
          creadaPorId: yo?.tipo === 'usuario' ? yo.id : null,
        },
      });
      await auditar(tx, 'api_keys', k.id, 'crear', null, publica(k));
      return k;
    });
    return { apiKey: publica(creada), clave };
  }

  /** Revocar es definitivo: una clave filtrada no debe poder reactivarse. */
  async revocar(id: string): Promise<ApiKeyPublica> {
    const antes = await this.prisma.cliente.apiKey.findUnique({ where: { id } });
    if (!antes) throw new NotFoundException(`API key ${id} no existe`);
    exigirEmisor(antes.emisorId);
    if (antes.revocadaEn) {
      throw new ConflictException({
        error: { code: 'YA_REVOCADA', message: 'La API key ya estaba revocada' },
      });
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.apiKey.update({
        where: { id },
        data: { activo: false, revocadaEn: new Date() },
      });
      await auditar(tx, 'api_keys', id, 'actualizar', publica(antes), publica(despues));
      return publica(despues);
    });
  }
}

@Controller()
export class ApiKeysController {
  constructor(private readonly apiKeys: ApiKeysService) {}

  @Get('emisores/:emisorId/api-keys')
  @Permiso('administracion:ver')
  listar(@Param('emisorId') emisorId: string) {
    return this.apiKeys.listar(emisorId);
  }

  @Post('emisores/:emisorId/api-keys')
  @Permiso('administracion:crear')
  crear(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.apiKeys.crear(emisorId, validar(esquemaApiKey, cuerpo));
  }

  @Post('api-keys/:id/revocar')
  @Permiso('administracion:modificar')
  @HttpCode(200)
  revocar(@Param('id') id: string) {
    return this.apiKeys.revocar(id);
  }
}
