import type { ProveedorIa, ResultadoIa } from '@emite-dte/database';

/** Un uso tal como lo devuelve la API (Decimal ya convertido a número). */
export interface UsoIaPublico {
  id: string;
  emisorId: string | null;
  funcion: string;
  proveedor: ProveedorIa;
  modelo: string;
  referencia: string | null;
  tokensEntrada: number;
  tokensSalida: number;
  tokensCacheLectura: number;
  tokensCacheEscritura: number;
  busquedas: number;
  costoUsd: number;
  ms: number;
  resultado: ResultadoIa;
  error: string | null;
  actorTipo: 'usuario' | 'api_key' | 'sistema';
  actorId: string | null;
  createdAt: string;
}

export interface TotalConsumo {
  usos: number;
  costoUsd: number;
  tokensEntrada: number;
  tokensSalida: number;
  busquedas: number;
}

export interface ConsumoIa {
  /** AAAA-MM. */
  mes: string;
  total: TotalConsumo;
  /** Un punto por día del mes, con cero donde no hubo uso. */
  porDia: Array<{ dia: string; costoUsd: number; usos: number }>;
  porFuncion: Array<{ funcion: string } & TotalConsumo>;
  porModelo: Array<{ modelo: string } & TotalConsumo>;
  porEmisor: Array<{ emisorId: string | null } & TotalConsumo>;
  porResultado: Record<ResultadoIa, number>;
}

const vacio = (): TotalConsumo => ({
  usos: 0,
  costoUsd: 0,
  tokensEntrada: 0,
  tokensSalida: 0,
  busquedas: 0,
});

function sumar(t: TotalConsumo, u: UsoIaPublico): void {
  t.usos += 1;
  t.costoUsd += u.costoUsd;
  t.tokensEntrada += u.tokensEntrada + u.tokensCacheLectura + u.tokensCacheEscritura;
  t.tokensSalida += u.tokensSalida;
  t.busquedas += u.busquedas;
}

const redondear = (t: TotalConsumo): TotalConsumo => ({
  ...t,
  costoUsd: Math.round(t.costoUsd * 1_000_000) / 1_000_000,
});

/** Día local (AAAA-MM-DD) de un instante, en la zona del proceso. */
export function diaLocal(instante: Date): string {
  const d = new Date(instante);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Agrega en memoria los usos de un mes (son decenas o cientos): por día, función, modelo y emisor. */
export function resumirUsos(mes: string, usos: UsoIaPublico[]): ConsumoIa {
  const total = vacio();
  const porFuncion = new Map<string, TotalConsumo>();
  const porModelo = new Map<string, TotalConsumo>();
  const porEmisor = new Map<string | null, TotalConsumo>();
  const porDia = new Map<string, { costoUsd: number; usos: number }>();
  const porResultado: Record<ResultadoIa, number> = { ok: 0, sin_datos: 0, error: 0 };
  const agrupar = <K>(mapa: Map<K, TotalConsumo>, clave: K, u: UsoIaPublico) => {
    const t = mapa.get(clave) ?? vacio();
    sumar(t, u);
    mapa.set(clave, t);
  };
  for (const u of usos) {
    sumar(total, u);
    agrupar(porFuncion, u.funcion, u);
    agrupar(porModelo, u.modelo, u);
    agrupar(porEmisor, u.emisorId, u);
    porResultado[u.resultado] += 1;
    const dia = diaLocal(new Date(u.createdAt));
    const d = porDia.get(dia) ?? { costoUsd: 0, usos: 0 };
    d.costoUsd += u.costoUsd;
    d.usos += 1;
    porDia.set(dia, d);
  }
  const [a, m] = mes.split('-').map(Number) as [number, number];
  const diasDelMes = new Date(a, m, 0).getDate();
  const dias = Array.from({ length: diasDelMes }, (_, i) => {
    const dia = `${mes}-${String(i + 1).padStart(2, '0')}`;
    const d = porDia.get(dia) ?? { costoUsd: 0, usos: 0 };
    return { dia, costoUsd: Math.round(d.costoUsd * 1_000_000) / 1_000_000, usos: d.usos };
  });
  const lista = <K extends string | null, N extends string>(
    mapa: Map<K, TotalConsumo>,
    nombre: N,
  ) =>
    [...mapa.entries()]
      .map(([k, t]) => ({ [nombre]: k, ...redondear(t) }) as { [P in N]: K } & TotalConsumo)
      .sort((x, y) => y.costoUsd - x.costoUsd);
  return {
    mes,
    total: redondear(total),
    porDia: dias,
    porFuncion: lista(porFuncion, 'funcion'),
    porModelo: lista(porModelo, 'modelo'),
    porEmisor: lista(porEmisor, 'emisorId'),
    porResultado,
  };
}
