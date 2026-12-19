import { describe, expect, it } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { diaLocal, resumirUsos, type UsoIaPublico } from './consumo';
import { prefijoClave } from './funciones';
import {
  LIMITE_SIN_TOPE,
  avisosDeGasto,
  conReservas,
  evaluarLimites,
  rangoMes,
  type Limite,
} from './limites';
import { BUSQUEDA_WEB_USD, costoUsd, precioDe } from './precios';
import { describirErrorDeUso } from './proveedores';

const limite = (extra: Partial<Limite> = {}): Limite => ({
  funcion: '*',
  ...LIMITE_SIN_TOPE,
  ...extra,
});
const gasto = (mesUsd = 0, diaUsd = 0, usosDia = 0) => ({ mesUsd, diaUsd, usosDia });

describe('precios', () => {
  it('cobra tokens y búsquedas con la lista del modelo', () => {
    // Un RUT típico con Haiku: 20k de entrada, 1k de salida y 3 búsquedas.
    const costo = costoUsd({
      modelo: 'claude-haiku-5-5',
      entrada: 20_000,
      salida: 1_000,
      cacheLectura: 0,
      cacheEscritura: 0,
      busquedas: 3,
    });
    expect(costo).toBeCloseTo(0.002 + 0.0005 + 3 * BUSQUEDA_WEB_USD, 6);
  });

  it('la caché se cobra a su precio y un alias con sufijo usa el de su familia', () => {
    expect(precioDe('claude-sonnet-5-5-20260601')?.nombre).toBe('Claude Sonnet 5.5');
    const costo = costoUsd({
      modelo: 'claude-sonnet-5-5-20260601',
      entrada: 0,
      salida: 0,
      cacheLectura: 1_000_000,
      cacheEscritura: 1_000_000,
      busquedas: 0,
    });
    expect(costo).toBeCloseTo(0.2 + 2.5, 6);
  });

  it('un modelo desconocido no cobra tokens (queda avisado en el log), pero sí búsquedas', () => {
    expect(precioDe('otro-modelo')).toBeNull();
    expect(
      costoUsd({
        modelo: 'otro-modelo',
        entrada: 1000,
        salida: 1000,
        cacheLectura: 0,
        cacheEscritura: 0,
        busquedas: 1,
      }),
    ).toBe(BUSQUEDA_WEB_USD);
  });
});

describe('límites', () => {
  it('sin topes todo pasa', () => {
    expect(
      evaluarLimites(
        { global: limite(), funcion: limite({ funcion: 'autocompletado_rut' }) },
        { global: gasto(500), funcion: gasto(500) },
        0.03,
      ),
    ).toEqual({ permitido: true });
  });

  it('apagar la IA entera o una función detiene la llamada', () => {
    expect(
      evaluarLimites(
        { global: limite({ activo: false }), funcion: limite() },
        { global: gasto(), funcion: gasto() },
        0.03,
      ).codigo,
    ).toBe('IA_APAGADA');
    const v = evaluarLimites(
      { global: limite(), funcion: limite({ activo: false }) },
      { global: gasto(), funcion: gasto() },
      0.03,
    );
    expect(v.codigo).toBe('IA_APAGADA');
    expect(v.motivo).toContain('función');
  });

  it('el presupuesto mensual cuenta el costo típico de la llamada que viene', () => {
    const limites = { global: limite({ presupuestoMensualUsd: 5 }), funcion: limite() };
    expect(evaluarLimites(limites, { global: gasto(4.96), funcion: gasto() }, 0.03).permitido).toBe(
      true,
    );
    const v = evaluarLimites(limites, { global: gasto(4.98), funcion: gasto() }, 0.03);
    expect(v.permitido).toBe(false);
    expect(v.codigo).toBe('IA_PRESUPUESTO_MENSUAL');
    expect(v.motivo).toContain('US$ 4.98 de US$ 5.00');
  });

  it('el límite diario y los usos por día valen por función', () => {
    expect(
      evaluarLimites(
        { global: limite(), funcion: limite({ limiteDiarioUsd: 1 }) },
        { global: gasto(10, 5), funcion: gasto(0.5, 0.99) },
        0.03,
      ).codigo,
    ).toBe('IA_LIMITE_DIARIO');
    expect(
      evaluarLimites(
        { global: limite(), funcion: limite({ maxUsosDia: 20 }) },
        { global: gasto(0, 0, 100), funcion: gasto(0, 0, 20) },
        0.03,
      ).codigo,
    ).toBe('IA_MAX_USOS_DIA');
    expect(
      evaluarLimites(
        { global: limite(), funcion: limite({ maxUsosDia: 20 }) },
        { global: gasto(0, 0, 100), funcion: gasto(0, 0, 19) },
        0.03,
      ).permitido,
    ).toBe(true);
  });

  it('avisa desde el porcentaje configurado y cuando se agota', () => {
    const limites = {
      '*': limite({ presupuestoMensualUsd: 10, avisoPorcentaje: 80 }),
      autocompletado_rut: limite({ funcion: 'autocompletado_rut', presupuestoMensualUsd: 2 }),
    };
    expect(avisosDeGasto(limites, { '*': 7.9, autocompletado_rut: 2.5 })).toEqual([
      '«autocompletado_rut» agotó su presupuesto del mes (US$ 2.50 de US$ 2.00).',
    ]);
    expect(avisosDeGasto(limites, { '*': 8, autocompletado_rut: 0 })).toEqual([
      'La IA lleva el 80 % de su presupuesto del mes (US$ 8.00 de US$ 10.00).',
    ]);
    expect(avisosDeGasto({ '*': limite() }, { '*': 100 })).toEqual([]);
  });

  it('las ejecuciones en vuelo cuentan contra el presupuesto antes de registrar su costo', () => {
    const registrado = {
      global: gasto(4.92, 1, 3),
      porFuncion: { autocompletado_rut: gasto(4.92, 1, 3) },
    };
    const g = conReservas(registrado, { autocompletado_rut: 2 }, () => 0.03);
    for (const x of [g.global, g.porFuncion.autocompletado_rut!]) {
      expect(x.mesUsd).toBeCloseTo(4.98, 6);
      expect(x.diaUsd).toBeCloseTo(1.06, 6);
      expect(x.usosDia).toBe(5);
    }
    // Lo registrado no se toca.
    expect(registrado.global.usosDia).toBe(3);
    // Con dos en vuelo, una tercera ya no cabe en US$ 5 aunque lo registrado sean 4,92.
    expect(
      evaluarLimites(
        { global: limite({ presupuestoMensualUsd: 5 }), funcion: limite() },
        { global: g.global, funcion: g.porFuncion.autocompletado_rut! },
        0.03,
      ).codigo,
    ).toBe('IA_PRESUPUESTO_MENSUAL');
  });

  it('el mes va del primer día al primero del siguiente, en la zona del proceso', () => {
    const { desde, hasta } = rangoMes('2026-12');
    expect(diaLocal(desde)).toBe('2026-12-01');
    expect(diaLocal(hasta)).toBe('2027-01-01');
  });
});

describe('claves', () => {
  it('muestra sólo el prefijo del proveedor y cuatro caracteres', () => {
    expect(prefijoClave('sk-ant-api03-Ab1xRESTO-DE-LA-CLAVE')).toBe('sk-ant-api03-Ab1x…');
    expect(prefijoClave('sk-ant-usr-Zz99RESTO')).toBe('sk-ant-usr-Zz99…');
    expect(prefijoClave('sk-proj-Qq12RESTO')).toBe('sk-proj-Qq12…');
    expect(prefijoClave('AIzaSyDRESTO')).toBe('AIzaSyDR…');
  });
});

describe('consumo', () => {
  const uso = (extra: Partial<UsoIaPublico>): UsoIaPublico => ({
    id: '00000000-0000-0000-0000-000000000001',
    emisorId: null,
    funcion: 'autocompletado_rut',
    proveedor: 'anthropic',
    modelo: 'claude-haiku-5-5',
    referencia: null,
    tokensEntrada: 100,
    tokensSalida: 10,
    tokensCacheLectura: 0,
    tokensCacheEscritura: 0,
    busquedas: 1,
    costoUsd: 0.01,
    ms: 1000,
    resultado: 'ok',
    error: null,
    actorTipo: 'usuario',
    actorId: null,
    createdAt: '2026-10-05T15:00:00.000Z',
    ...extra,
  });

  it('agrega por día, función, modelo y emisor, con los días del mes completos', () => {
    const r = resumirUsos('2026-10', [
      uso({}),
      uso({ modelo: 'claude-sonnet-5-5', costoUsd: 0.1, resultado: 'sin_datos' }),
      uso({ createdAt: '2026-10-20T12:00:00.000Z', emisorId: 'e1', costoUsd: 0.02 }),
    ]);
    expect(r.total).toEqual({
      usos: 3,
      costoUsd: 0.13,
      tokensEntrada: 300,
      tokensSalida: 30,
      busquedas: 3,
    });
    expect(r.porDia).toHaveLength(31);
    expect(r.porDia.find((d) => d.dia === '2026-10-05')).toEqual({
      dia: '2026-10-05',
      costoUsd: 0.11,
      usos: 2,
    });
    expect(r.porDia.find((d) => d.dia === '2026-10-06')).toEqual({
      dia: '2026-10-06',
      costoUsd: 0,
      usos: 0,
    });
    expect(r.porModelo.map((m) => m.modelo)).toEqual(['claude-sonnet-5-5', 'claude-haiku-5-5']);
    expect(r.porEmisor.map((e) => e.emisorId)).toEqual([null, 'e1']);
    expect(r.porResultado).toEqual({ ok: 2, sin_datos: 1, error: 0 });
  });
});

describe('describirErrorDeUso', () => {
  it('ante una clave rechazada dice dónde cambiarla, sin la respuesta cruda del proveedor', () => {
    const cuerpo = {
      type: 'error',
      error: { type: 'authentication_error', message: 'invalid x-api-key' },
    };
    const error = Anthropic.APIError.generate(401, cuerpo, undefined, new Headers());
    const texto = describirErrorDeUso(error);
    expect(texto).toContain('«Inteligencia artificial»');
    expect(texto).not.toContain('x-api-key');
  });

  it('deja los demás errores como describirError', () => {
    expect(describirErrorDeUso(new Error('sin red'))).toBe('sin red');
  });
});
