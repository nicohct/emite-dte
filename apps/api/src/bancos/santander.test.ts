import { describe, expect, it } from 'vitest';
import { leerCartola } from './lectores';
import { esSantander, leerSantanderCsv, leerSantanderTxt } from './santander';

// Cartolas sintéticas con la forma de las exportaciones de Santander: nombres, cuentas y montos
// inventados.

const c = (pesos: number) => `+${String(pesos * 100).padStart(16, '0')}`;

function csv(movs: string[], saldos = [100_000, 230_000, 180_000, 50_000]): string {
  return [
    ' ',
    'CARTOLA CIERRE ;CUENTA CORRIENTE MONEDA LEGAL',
    ' ',
    'Cuenta ;0-000-0000000-0',
    'Nombre Cliente ;EMPRESA DE PRUEBA SPA',
    ' ',
    ';Cartola;Desde;Hasta',
    ';7;01/03/2026;31/03/2026',
    ';Saldo Inicial($);Cheques/Cargos($);Depositos/Abonos($);Saldo Final($)',
    `;${saldos.map(c).join(';')}`,
    ' ',
    ';Num. Doc.;Fecha;Sucursal;Descripcion;Cargos;Abonos;Saldo Diario',
    ' ',
    ...movs,
  ].join('\r\n');
}

// Saldo inicial 100.000. Día 3: abono 200.000 y cargo 30.000 (cierre 270.000, en la primera fila).
// Día 10: cargo 120.000 (cierre 150.000). Día 20: cargo 100.000 (cierre 50.000).
const MOVS_CSV = [
  `;000004321;03/03/2026;Centro     ;Transf. Cliente Uno               ;;${c(200_000)};${c(270_000)}`,
  `;        0;03/03/2026;Centro     ;Transf a Proveedor Dos            ;${c(30_000)};;`,
  `;        0;10/03/2026;G.Finanzas ;PAGO PROVEEDOR  SERVICI           ;${c(120_000)};;${c(150_000)}`,
  `;        0;20/03/2026;Centro     ;COM.MANTENCION PLAN               ;${c(100_000)};;${c(50_000)}`,
];

const p = (pesos: number) => `${pesos < 0 ? '-' : ''}${Math.abs(pesos).toLocaleString('es-CL')},00`;

function lineaTxt(
  doc: string,
  ddmm: string,
  glosa: string,
  cargo: number | null,
  abono: number | null,
  saldo: number | null,
): string {
  return (
    doc.padStart(9) +
    '    ' +
    ddmm +
    '   ' +
    'Centro'.padEnd(13) +
    glosa.padEnd(34) +
    (cargo === null ? '' : p(cargo)).padStart(22) +
    (abono === null ? '' : p(abono)).padStart(22) +
    (saldo === null ? '' : p(saldo)).padStart(21)
  );
}

function txt(desde: string, hasta: string, movs: string[], si = 100_000, sf = 50_000): string {
  return [
    'EMPRESA DE PRUEBA SPA',
    'RUT : 11.111.111-1',
    '                                                                 BANCO BCO. SANTANDER',
    '                                                                 CARTOLA CIERRE',
    '                                                        CUENTA CORRIENTE MONEDA LEGAL',
    '                                                Cartola        Desde         Hasta      No Mov',
    `                                                  007       ${desde}    ${hasta}    000004`,
    '      Saldo Inicial($)       Cheques/Cargos($)     Depositos/Abonos($)          Saldo Final($)',
    `${p(si).padStart(22)}${p(250_000).padStart(24)}${p(200_000).padStart(24)}${p(sf).padStart(24)}`,
    '                                      M  O  V  I  M  I  E  N  T  O  S',
    'Num. Doc.  Fecha   Sucursal     Descripcion                         Cargos                Abonos        Saldos Diarios',
    '-'.repeat(118),
    ...movs,
    '-'.repeat(118),
  ].join('\r\n');
}

const MOVS_TXT = [
  lineaTxt('000004321', '03/03', 'Transf. Cliente Uno', null, 200_000, 270_000),
  lineaTxt('0', '03/03', 'Transf a Proveedor Dos', 30_000, null, null),
  lineaTxt('0', '10/03', 'PAGO PROVEEDOR  SERVICI', 120_000, null, 150_000),
  lineaTxt('0', '20/03', 'COM.MANTENCION PLAN', 100_000, null, 50_000),
];

const ESPERADO = [
  { fecha: '2026-03-03', monto: 200_000, saldo: 300_000, documento: '4321' },
  { fecha: '2026-03-03', monto: -30_000, saldo: 270_000, documento: null },
  { fecha: '2026-03-10', monto: -120_000, saldo: 150_000, documento: null },
  { fecha: '2026-03-20', monto: -100_000, saldo: 50_000, documento: null },
];

describe('cartola de Santander', () => {
  it('reconoce el CSV y el TXT', () => {
    expect(esSantander(csv(MOVS_CSV))).toBe('csv');
    expect(esSantander(txt('01/03/2026', '31/03/2026', MOVS_TXT))).toBe('txt');
    expect(esSantander('fecha;glosa;cargo;abono\n')).toBeNull();
  });

  it('lee el CSV en centavos y valida con los saldos, no con los totales de la cabecera', () => {
    const r = leerSantanderCsv(csv(MOVS_CSV));
    expect(r.formato).toBe('santander');
    expect(r.saldoInicial).toBe(100_000);
    expect(r.saldoFinal).toBe(50_000);
    expect(r.movimientos).toMatchObject(ESPERADO);
    expect(r.movimientos[3]!.glosa).toBe('COM.MANTENCION PLAN');
    expect(r.avisos).toEqual([]);
  });

  it('lee el TXT de ancho fijo con el mismo resultado', () => {
    const r = leerSantanderTxt(txt('01/03/2026', '31/03/2026', MOVS_TXT));
    expect(r.saldoInicial).toBe(100_000);
    expect(r.saldoFinal).toBe(50_000);
    expect(r.movimientos).toMatchObject(ESPERADO);
    expect(r.movimientos[0]!.glosa).toBe('Transf. Cliente Uno');
    expect(r.avisos).toEqual([]);
  });

  it('en el TXT, una cartola de diciembre a enero pone cada fecha en su año', () => {
    const r = leerSantanderTxt(
      txt(
        '15/12/2025',
        '14/01/2026',
        [
          lineaTxt('0', '20/12', 'Transf. Cliente Uno', null, 50_000, 150_000),
          lineaTxt('0', '05/01', 'COM.MANTENCION PLAN', 100_000, null, 50_000),
        ],
        100_000,
        50_000,
      ),
    );
    expect(r.movimientos.map((m) => m.fecha)).toEqual(['2025-12-20', '2026-01-05']);
    expect(r.avisos).toEqual([]);
  });

  it('acepta un saldo negativo (sobregiro)', () => {
    const r = leerSantanderTxt(
      txt(
        '01/03/2026',
        '31/03/2026',
        [lineaTxt('0', '04/03', 'Transf a Proveedor Dos', 80_000, null, -30_000)],
        50_000,
        -30_000,
      ),
    );
    expect(r.saldoFinal).toBe(-30_000);
    expect(r.movimientos[0]).toMatchObject({ monto: -80_000, saldo: -30_000 });
    expect(r.avisos).toEqual([]);
  });

  it('avisa si falta un movimiento y los saldos no cuadran', () => {
    const r = leerSantanderCsv(csv(MOVS_CSV.slice(0, 3)));
    expect(r.avisos[0]).toMatch(/no cuadran/);
  });

  it('leerCartola elige el lector de Santander y no lee los montos como pesos', async () => {
    const r = await leerCartola(Buffer.from(csv(MOVS_CSV), 'latin1'), 'cartola.csv');
    expect(r.formato).toBe('santander');
    expect(r.movimientos[0]!.monto).toBe(200_000);
  });

  it('rechaza el CA4 con un mensaje que dice qué descargar', async () => {
    await expect(leerCartola(Buffer.from('000000007+0001'), '0001_007.CA4')).rejects.toThrow(
      /CSV o TXT/,
    );
  });
});
