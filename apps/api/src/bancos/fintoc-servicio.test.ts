import { describe, expect, it } from 'vitest';
import type { CifradorService, ConfigService, PrismaService } from '../comun/comun.module';
import { BancosService } from './bancos.service';

const servicio = (clave?: string) =>
  new BancosService(
    {} as PrismaService,
    { valores: { FINTOC_SECRET_KEY: clave } } as unknown as ConfigService,
    {} as CifradorService,
  );

describe('conector Fintoc apagado por omisión', () => {
  it('sin FINTOC_SECRET_KEY no aparece ni se puede usar', async () => {
    const s = servicio();
    expect(s.fuentes()).toEqual({ fintoc: { habilitado: false } });
    await expect(
      s.conectarFintoc('00000000-0000-4000-8000-000000000001', 'c', 'acc_1', 'link_token_x'),
    ).rejects.toMatchObject({ response: { error: { code: 'FINTOC_DESHABILITADO' } } });
    await expect(
      s.sincronizarFintoc('00000000-0000-4000-8000-000000000001', 'c', { simular: true }),
    ).rejects.toMatchObject({ response: { error: { code: 'FINTOC_DESHABILITADO' } } });
  });

  it('con la clave queda habilitado', () => {
    expect(servicio('sk_test_x').fuentes()).toEqual({ fintoc: { habilitado: true } });
  });
});
