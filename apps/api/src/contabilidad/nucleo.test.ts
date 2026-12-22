import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASIFICADOR_SII, CONCEPTOS_SII, codigoSii, esCodigoDeGrupo } from './clasificador';
import {
  codigoMadre,
  codigosEfectivos,
  errorCodigoSii,
  errorUbicacion,
  planSincronizacion,
  siguienteCodigo,
  type CuentaExistente,
} from './nucleo';
import { CAMBIOS_PLAN, CATEGORIAS_BASE, PLAN_BASE, PLAN_VERSION } from './reglas';

describe('clasificador SII', () => {
  it('tiene códigos únicos con el formato X.YY.ZZ.WW y los 18 conceptos', () => {
    const codigos = CLASIFICADOR_SII.map((c) => c.codigo);
    expect(new Set(codigos).size).toBe(codigos.length);
    for (const c of codigos) expect(c).toMatch(/^[123]\.\d{2}\.\d{2}\.\d{2}$/);
    expect(CONCEPTOS_SII).toHaveLength(18);
    expect(codigoSii('1.01.01.00')?.nombre).toBe('Disponible');
    expect(esCodigoDeGrupo('1.01.00.00')).toBe(true);
    expect(esCodigoDeGrupo('1.01.01.00')).toBe(false);
  });
});

describe('plan base con códigos SII', () => {
  it('cada cuenta tiene un código del clasificador que sirve para su clase', () => {
    for (const c of PLAN_BASE) {
      if (c.sistema === 'resultado_ejercicio') {
        expect(c.codigoSii).toBeNull();
        continue;
      }
      expect(c.codigoSii, c.codigo).not.toBeNull();
      expect(errorCodigoSii(c), c.codigo).toBeNull();
    }
  });

  it('las cuentas de resultado que reciben asientos llevan concepto; las de balance no', () => {
    for (const c of PLAN_BASE.filter((x) => x.imputable)) {
      if (c.tipo === 'ingreso' || c.tipo === 'gasto') expect(c.conceptoSii, c.codigo).toBeTruthy();
      else expect(c.conceptoSii, c.codigo).toBeUndefined();
    }
    expect(PLAN_BASE.find((c) => c.sistema === 'compras')?.conceptoSii).toBe(1661);
    expect(PLAN_BASE.find((c) => c.sistema === 'ventas')?.conceptoSii).toBe(1657);
  });

  it('las categorías siguen apuntando a cuentas imputables', () => {
    for (const codigo of Object.values(CATEGORIAS_BASE)) {
      expect(PLAN_BASE.find((c) => c.codigo === codigo)?.imputable).toBe(true);
    }
  });

  it('la migración asocia las cuentas existentes con los mismos códigos que PLAN_BASE', () => {
    const dir = join(__dirname, '../../../../packages/database/prisma/migrations');
    const carpeta = readdirSync(dir).find((d) => d.endsWith('_plan_cuentas_codigos_sii'))!;
    const sql = readFileSync(join(dir, carpeta, 'migration.sql'), 'utf8');
    const filas = [
      ...sql.matchAll(
        /"codigo_sii" = (NULL|'[^']+'), "concepto_sii" = (NULL|\d+), "nombre_oficial" = '[^']+', "base_codigo" = '([^']+)' WHERE "codigo" = '([^']+)' AND "tipo" = '(\w+)'/g,
      ),
    ];
    expect(filas).toHaveLength(PLAN_BASE.filter((c) => !c.desde).length);
    for (const [, sii, concepto, base, codigo, tipo] of filas) {
      const c = PLAN_BASE.find((x) => x.codigo === codigo)!;
      expect(base).toBe(codigo);
      expect(tipo).toBe(c.tipo);
      expect(sii === 'NULL' ? null : sii!.slice(1, -1)).toBe(c.codigoSii);
      // La versión 3 agregó conceptos a los títulos; la migración trae los de la versión 1.
      if (c.imputable)
        expect(concepto === 'NULL' ? undefined : Number(concepto)).toBe(c.conceptoSii);
    }
  });
});

describe('validación de códigos', () => {
  it('rechaza códigos que no existen, de otra clase o de grupo en una cuenta imputable', () => {
    expect(errorCodigoSii({ tipo: 'activo', imputable: true, codigoSii: '1.01.02.00' })).toMatch(
      /no está en el clasificador/,
    );
    expect(errorCodigoSii({ tipo: 'gasto', imputable: true, codigoSii: '1.01.01.00' })).toMatch(
      /no corresponde a una cuenta de gasto/,
    );
    expect(
      errorCodigoSii({ tipo: 'patrimonio', imputable: true, codigoSii: '2.01.11.00' }),
    ).toMatch(/no corresponde/);
    expect(errorCodigoSii({ tipo: 'activo', imputable: true, codigoSii: '1.01.00.00' })).toMatch(
      /agrupa cuentas/,
    );
    expect(
      errorCodigoSii({ tipo: 'activo', imputable: false, codigoSii: '1.01.00.00' }),
    ).toBeNull();
  });

  it('el concepto existe, es sólo de resultados y calza con la clase', () => {
    expect(errorCodigoSii({ tipo: 'gasto', imputable: true, conceptoSii: 1661 })).toBeNull();
    expect(errorCodigoSii({ tipo: 'gasto', imputable: true, conceptoSii: 1657 })).toMatch(
      /no corresponde a una cuenta de gasto/,
    );
    expect(errorCodigoSii({ tipo: 'activo', imputable: true, conceptoSii: 1661 })).toMatch(
      /sólo para cuentas de resultado/,
    );
    expect(errorCodigoSii({ tipo: 'ingreso', imputable: true, conceptoSii: 1234 })).toMatch(
      /no es un código de concepto/,
    );
  });
});

describe('árbol de cuentas', () => {
  const cuentas = [
    { codigo: '5', tipo: 'gasto' as const, codigoSii: '3.01.00.00', conceptoSii: null },
    { codigo: '5.2', tipo: 'gasto' as const, codigoSii: '3.01.03.00', conceptoSii: null },
    { codigo: '5.2.01', tipo: 'gasto' as const, codigoSii: '3.01.03.00', conceptoSii: 1140 },
    { codigo: '5.2.01.01', tipo: 'gasto' as const, codigoSii: null, conceptoSii: null },
    { codigo: '9.1', tipo: 'gasto' as const, codigoSii: null, conceptoSii: null },
    { codigo: '5.2.50', tipo: 'activo' as const, codigoSii: null, conceptoSii: null },
    {
      codigo: '5.2.60',
      tipo: 'gasto' as const,
      codigoSii: null,
      conceptoSii: null,
      baseCodigo: '5.2.60',
    },
  ];

  it('una cuenta nueva necesita a su madre, de la misma clase', () => {
    expect(codigoMadre('5.2.01')).toBe('5.2');
    expect(codigoMadre('5')).toBeNull();
    expect(errorUbicacion({ codigo: '5.2.12', tipo: 'gasto' }, cuentas)).toBeNull();
    expect(errorUbicacion({ codigo: '6', tipo: 'gasto' }, cuentas)).toBeNull();
    expect(errorUbicacion({ codigo: '5.3.01', tipo: 'gasto' }, cuentas)).toMatch(/Primero cree/);
    expect(errorUbicacion({ codigo: '5.2.12', tipo: 'activo' }, cuentas)).toMatch(/misma clase/);
  });

  it('una subcuenta sin códigos hereda los de su madre', () => {
    const e = codigosEfectivos(cuentas);
    expect(e.get('5.2.01.01')).toEqual({
      codigoSiiEfectivo: '3.01.03.00',
      conceptoSiiEfectivo: 1140,
      heredado: true,
    });
    expect(e.get('5.2.01')?.heredado).toBe(false);
    expect(e.get('5.2.50')?.codigoSiiEfectivo).toBeNull();
    expect(e.get('5.2.60')?.codigoSiiEfectivo).toBeNull();
    expect(e.get('9.1')).toEqual({
      codigoSiiEfectivo: null,
      conceptoSiiEfectivo: null,
      heredado: false,
    });
  });
});

describe('versión del plan global', () => {
  const desdeBase = (codigos: string[], cambios: Partial<CuentaExistente> = {}) =>
    PLAN_BASE.filter((b) => codigos.includes(b.codigo)).map((b): CuentaExistente => ({
      id: `id-${b.codigo}`,
      codigo: b.codigo,
      nombre: b.nombre,
      tipo: b.tipo,
      sistema: b.sistema ?? null,
      baseCodigo: b.codigo,
      codigoSii: b.codigoSii,
      conceptoSii: b.conceptoSii ?? null,
      nombreOficial: b.nombre,
      ...cambios,
    }));
  const v1 = PLAN_BASE.filter((b) => !b.desde).map((b) => b.codigo);

  it('cada versión tiene sus cambios anotados y las cuentas nuevas no pasan la vigente', () => {
    for (let v = 1; v <= PLAN_VERSION; v++) expect(CAMBIOS_PLAN[v]?.length).toBeGreaterThan(0);
    for (const b of PLAN_BASE) expect(b.desde ?? 1).toBeLessThanOrEqual(PLAN_VERSION);
  });

  it('un plan vacío recibe el plan completo, con cada madre antes que sus hijas', () => {
    const p = planSincronizacion([], PLAN_BASE);
    expect(p.crear).toHaveLength(PLAN_BASE.length);
    expect(p.conflictos).toEqual([]);
    const vistos = new Set<string>();
    for (const c of p.crear) {
      const madre = codigoMadre(c.codigo);
      if (madre) expect(vistos.has(madre), c.codigo).toBe(true);
      vistos.add(c.codigo);
    }
  });

  it('un plan anterior sólo recibe las cuentas nuevas y el concepto de los títulos, sin cambiar nombres visibles', () => {
    const titulosV1 = ['4', '5', '5.1', '5.2'];
    const existentes = desdeBase(v1).map((e) =>
      e.codigo === '1.1.02'
        ? { ...e, nombre: 'Banco Estado' }
        : titulosV1.includes(e.codigo)
          ? { ...e, conceptoSii: null }
          : e,
    );
    const p = planSincronizacion(existentes, PLAN_BASE);
    expect(p.crear.map((c) => c.codigo).sort()).toEqual(
      PLAN_BASE.filter((b) => b.desde === 2)
        .map((b) => b.codigo)
        .sort(),
    );
    expect(p.actualizar.map((a) => a.base.codigo).sort()).toEqual(['4', '5', '5.1', '5.2']);
    expect(p.actualizar.every((a) => !a.base.imputable)).toBe(true);
    expect(p.conflictos).toEqual([]);
  });

  it('corrige el código SII de una cuenta base y asocia una antigua sin código', () => {
    const existentes = [
      ...desdeBase(['1', '1.1'], {}),
      ...desdeBase(['1.1.01'], { codigoSii: '1.01.99.00' }),
      ...desdeBase(['1.1.02'], { baseCodigo: null, codigoSii: null, nombreOficial: null }),
    ];
    const p = planSincronizacion(existentes, PLAN_BASE);
    expect(p.actualizar.map((a) => a.base.codigo).sort()).toEqual(['1.1.01', '1.1.02']);
  });

  it('una cuenta nueva del plan global cuyo código ocupa una cuenta propia queda en conflicto, con sus hijas', () => {
    const existentes = [
      ...desdeBase(v1),
      {
        id: 'propia',
        codigo: '5.3',
        nombre: 'Gastos del directorio',
        tipo: 'gasto' as const,
        sistema: null,
        baseCodigo: null,
        codigoSii: null,
        conceptoSii: null,
        nombreOficial: null,
      },
    ];
    const p = planSincronizacion(existentes, PLAN_BASE);
    const enConflicto = p.conflictos.map((c) => c.codigo);
    expect(enConflicto).toContain('5.3');
    expect(enConflicto).toContain('5.3.01');
    expect(p.crear.some((c) => c.codigo.startsWith('5.3'))).toBe(false);
    expect(p.actualizar.some((a) => a.id === 'propia')).toBe(false);
  });
});

describe('código automático (modo simple)', () => {
  it('toma el siguiente libre bajo la madre y deja los finales 90 a 99 al plan base', () => {
    const codigos = ['5', '5.1', '5.2', '5.3', '5.2.01', '5.2.11', '5.2.99', '1.2.90'];
    expect(siguienteCodigo('5.2', codigos)).toBe('5.2.12');
    expect(siguienteCodigo('5', codigos)).toBe('5.4');
    expect(siguienteCodigo('1.2', codigos)).toBe('1.2.01');
    expect(siguienteCodigo('5.2.01', codigos)).toBe('5.2.01.01');
    const llenos = Array.from({ length: 89 }, (_, i) => `4.1.${String(i + 1).padStart(2, '0')}`);
    expect(siguienteCodigo('4.1', [...llenos, '4.1.99'])).toBe('4.1.100');
  });
});
