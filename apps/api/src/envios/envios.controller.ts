import { Controller, Get, HttpCode, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { condicionEmisor, emisoresPermitidos, exigirEmisor } from '../auth/contexto';
import { ColaService, PrismaService } from '../comun/comun.module';
import { esperaEstado, listarPendientes } from './pendientes';

@Controller('envios-sii')
export class EnviosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cola: ColaService,
  ) {}

  @Get()
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  listar(@Query('emisorId') emisorId?: string) {
    return this.prisma.cliente.envioSii.findMany({
      where: { emisorId: condicionEmisor(emisorId) },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        emisorId: true,
        ambiente: true,
        trackId: true,
        estado: true,
        intentos: true,
        ultimoError: true,
        enviadoEn: true,
        resueltoEn: true,
        createdAt: true,
        dtes: { select: { dteId: true, estadoDte: true, glosa: true } },
      },
    });
  }

  /**
   * Documentos propios sin estado final del SII, del más antiguo al más nuevo, con su último
   * envío y si la cola los tiene en curso. `atascado`: sin trabajo vivo (el barrido del worker lo
   * reencola a los 30 minutos si tiene menos de 7 días).
   */
  @Get('pendientes')
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  async pendientes(@Query('emisorId') emisorId?: string) {
    const ahora = Date.now();
    if (emisorId) exigirEmisor(emisorId);
    const filas = await listarPendientes(this.prisma.cliente, emisorId ?? emisoresPermitidos());
    return filas.map((p) => ({
      ...p,
      horas: Math.floor((ahora - p.emitidoEn.getTime()) / 3600_000),
      atascado: esperaEstado(p) ? !p.consultaEnCola && !p.envioEnCola : !p.envioEnCola,
    }));
  }

  @Get(':id')
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  async obtener(@Param('id') id: string) {
    const envio = await this.prisma.cliente.envioSii.findUnique({
      where: { id },
      include: { dtes: true },
    });
    if (!envio) throw new NotFoundException(`Envío ${id} no existe`);
    exigirEmisor(envio.emisorId);
    return envio;
  }

  /** Fuerza una consulta de estado ahora (encola el trabajo sin espera). */
  @Post(':id/consultar-estado')
  @Permiso('ventas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(202)
  async consultar(@Param('id') id: string) {
    await this.obtener(id);
    await this.cola.encolarConsulta(id, 0);
    return { encolado: true };
  }
}
