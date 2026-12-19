import {
  Body,
  ConflictException,
  Controller,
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
import { ALCANCES_API_KEY, principalActual } from './contexto';

export const esquemaApiKey = z.object({
  /** Sistema que la usa: "CRM", "Tienda web"… */
  nombre: z.string().trim().min(1).max(80),
  alcances: z
    .array(z.enum(ALCANCES_API_KEY))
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
  listar(@Param('emisorId') emisorId: string) {
    return this.apiKeys.listar(emisorId);
  }

  @Post('emisores/:emisorId/api-keys')
  crear(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.apiKeys.crear(emisorId, validar(esquemaApiKey, cuerpo));
  }

  @Post('api-keys/:id/revocar')
  @HttpCode(200)
  revocar(@Param('id') id: string) {
    return this.apiKeys.revocar(id);
  }
}
