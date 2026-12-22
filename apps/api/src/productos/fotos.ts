import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { ConfigService, PrismaService } from '../comun/comun.module';

const TIPOS = {
  jpg: {
    mime: 'image/jpeg',
    firma: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  png: {
    mime: 'image/png',
    firma: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
  },
  webp: {
    mime: 'image/webp',
    firma: (b: Buffer) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
} as const;

type Extension = keyof typeof TIPOS;

/** El formato según los primeros bytes (no según lo que diga quien sube el archivo). */
export function formatoImagen(bytes: Buffer): Extension | null {
  for (const [ext, t] of Object.entries(TIPOS) as Array<[Extension, (typeof TIPOS)[Extension]]>) {
    if (t.firma(bytes)) return ext;
  }
  return null;
}

export const MAX_FOTO = 2 * 1024 * 1024;

/**
 * Foto de un producto en disco (`<FILES_DIR>/<emisor>/productos/<id>.<ext>`), en el mismo volumen
 * que los PDF, que entra en el respaldo diario. Decisión reversible: si más
 * adelante conviene un almacenamiento compatible con S3, sólo cambia esta clase.
 */
@Injectable()
export class FotosProductoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async guardar(id: string, imagenBase64: string): Promise<{ tieneFoto: true }> {
    const producto = await this.producto(id);
    const bytes = Buffer.from(imagenBase64.replace(/^data:[^,]*,/, ''), 'base64');
    if (bytes.length > MAX_FOTO) {
      throw new BadRequestException({
        error: {
          code: 'FOTO_GRANDE',
          message: 'La foto pesa más de 2 MB: achíquela antes de subirla',
        },
      });
    }
    const ext = formatoImagen(bytes);
    if (!ext) {
      throw new BadRequestException({
        error: { code: 'FOTO_FORMATO', message: 'La foto tiene que ser JPEG, PNG o WebP' },
      });
    }
    const relativa = join(producto.emisorId, 'productos', `${producto.id}.${ext}`);
    const destino = join(this.config.valores.FILES_DIR, relativa);
    await mkdir(dirname(destino), { recursive: true });
    await writeFile(destino, bytes);
    if (producto.fotoPath && producto.fotoPath !== relativa)
      await this.borrarArchivo(producto.fotoPath);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.producto.update({ where: { id }, data: { fotoPath: relativa } });
      await auditar(
        tx,
        'productos',
        id,
        'actualizar',
        { fotoPath: producto.fotoPath },
        { fotoPath: relativa },
      );
    });
    return { tieneFoto: true };
  }

  async leer(id: string): Promise<{ bytes: Buffer; mime: string }> {
    const producto = await this.producto(id);
    if (!producto.fotoPath) throw new NotFoundException('El producto no tiene foto');
    const bytes = await readFile(join(this.config.valores.FILES_DIR, producto.fotoPath)).catch(
      () => {
        throw new NotFoundException('La foto no está en el disco');
      },
    );
    const ext = formatoImagen(bytes) ?? 'jpg';
    return { bytes, mime: TIPOS[ext].mime };
  }

  async quitar(id: string): Promise<{ tieneFoto: false }> {
    const producto = await this.producto(id);
    if (producto.fotoPath) {
      await this.borrarArchivo(producto.fotoPath);
      await this.prisma.cliente.$transaction(async (tx) => {
        await tx.producto.update({ where: { id }, data: { fotoPath: null } });
        await auditar(
          tx,
          'productos',
          id,
          'actualizar',
          { fotoPath: producto.fotoPath },
          { fotoPath: null },
        );
      });
    }
    return { tieneFoto: false };
  }

  private async producto(id: string) {
    const p = await this.prisma.cliente.producto.findUnique({
      where: { id },
      select: { id: true, emisorId: true, fotoPath: true },
    });
    if (!p) throw new NotFoundException(`Producto ${id} no existe`);
    exigirEmisor(p.emisorId);
    return p;
  }

  private async borrarArchivo(relativa: string): Promise<void> {
    await rm(join(this.config.valores.FILES_DIR, relativa), { force: true });
  }
}
