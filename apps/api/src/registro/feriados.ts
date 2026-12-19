/**
 * Feriados nacionales de Chile, calculados por año a partir de la ley: fijos, Semana Santa, los
 * que se trasladan a lunes (Ley 19.668), el de las iglesias evangélicas (Ley 20.299), los
 * «sándwich» de Fiestas Patrias (Ley 20.215) y el de los pueblos indígenas en el solsticio de
 * invierno (Ley 21.357). Quedan fuera los regionales (Arica, Chillán), los de elecciones y los que
 * fije una ley especial: la fecha que se calcule con ellos es una estimación.
 */

const iso = (a: number, m: number, d: number): string =>
  `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Día de la semana (0 domingo … 6 sábado) de una fecha civil. */
const diaSemana = (a: number, m: number, d: number): number =>
  new Date(Date.UTC(a, m - 1, d)).getUTCDay();

/** Suma días a una fecha civil y la devuelve como AAAA-MM-DD. */
function mover(a: number, m: number, d: number, dias: number): string {
  const f = new Date(Date.UTC(a, m - 1, d + dias));
  return f.toISOString().slice(0, 10);
}

/** Domingo de Pascua (algoritmo de Meeus/Jones/Butcher, calendario gregoriano). */
function pascua(a: number): { m: number; d: number } {
  const x = a % 19;
  const b = Math.floor(a / 100);
  const c = a % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * x + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const n = Math.floor((x + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * n + 114) / 31);
  return { m: mes, d: ((h + l - 7 * n + 114) % 31) + 1 };
}

/** Términos periódicos del equinoccio/solsticio (Meeus, «Astronomical Algorithms», tabla 27.C). */
const TERMINOS_SOLSTICIO: Array<[number, number, number]> = [
  [485, 324.96, 1934.136],
  [203, 337.23, 32964.467],
  [199, 342.08, 20.186],
  [182, 27.85, 445267.112],
  [156, 73.14, 45036.886],
  [136, 171.52, 22518.443],
  [77, 222.54, 65928.934],
  [74, 296.72, 3034.906],
  [70, 243.58, 9037.513],
  [58, 119.81, 33718.147],
  [52, 297.17, 150.678],
  [50, 21.02, 2281.232],
  [45, 247.54, 29929.562],
  [44, 325.15, 31555.956],
  [29, 60.93, 4443.417],
  [18, 155.12, 67555.328],
  [17, 288.79, 4562.452],
  [16, 198.04, 62894.029],
  [14, 199.76, 31436.921],
  [12, 95.39, 14577.848],
  [12, 287.11, 31931.756],
  [12, 320.81, 34777.259],
  [9, 227.73, 1222.114],
  [8, 15.45, 16859.074],
];

/**
 * Día del solsticio de junio en hora de Chile continental (UTC−4 en invierno): el feriado de los
 * pueblos indígenas cae ese día. Error de un par de minutos; basta para el día.
 */
export function solsticioJunio(a: number): string {
  const y = (a - 2000) / 1000;
  const jde0 =
    2451716.56767 + 365241.62603 * y + 0.00325 * y ** 2 + 0.00888 * y ** 3 - 0.0003 * y ** 4;
  const t = (jde0 - 2451545) / 36525;
  const rad = Math.PI / 180;
  const w = (35999.373 * t - 2.47) * rad;
  const dl = 1 + 0.0334 * Math.cos(w) + 0.0007 * Math.cos(2 * w);
  const s = TERMINOS_SOLSTICIO.reduce((acc, [A, B, C]) => acc + A * Math.cos((B + C * t) * rad), 0);
  const jde = jde0 + (0.00001 * s) / dl;
  // JDE → milisegundos Unix; la diferencia TT−UT (~70 s) no cambia el día.
  const utc = (jde - 2440587.5) * 86400000;
  return new Date(utc - 4 * 3600000).toISOString().slice(0, 10);
}

/** Ley 19.668: martes a jueves al lunes anterior, viernes al lunes siguiente. */
function aLunes(a: number, m: number, d: number): string {
  const ds = diaSemana(a, m, d);
  if (ds >= 2 && ds <= 4) return mover(a, m, d, 1 - ds);
  if (ds === 5) return mover(a, m, d, 3);
  return iso(a, m, d);
}

const cache = new Map<number, Set<string>>();

export function feriadosChile(a: number): Set<string> {
  const guardado = cache.get(a);
  if (guardado) return guardado;
  const p = pascua(a);
  const f = new Set<string>([
    iso(a, 1, 1),
    mover(a, p.m, p.d, -2), // Viernes Santo
    mover(a, p.m, p.d, -1), // Sábado Santo
    iso(a, 5, 1),
    iso(a, 5, 21),
    solsticioJunio(a),
    aLunes(a, 6, 29), // San Pedro y San Pablo
    iso(a, 7, 16),
    iso(a, 8, 15),
    iso(a, 9, 18),
    iso(a, 9, 19),
    aLunes(a, 10, 12), // Encuentro de dos mundos
    iso(a, 11, 1),
    iso(a, 12, 8),
    iso(a, 12, 25),
  ]);
  // Ley 20.215: si el 18 es martes, también el 17; si el 19 es jueves, también el 20.
  if (diaSemana(a, 9, 18) === 2) f.add(iso(a, 9, 17));
  if (diaSemana(a, 9, 19) === 4) f.add(iso(a, 9, 20));
  // Ley 20.299: 31 de octubre; si es martes, el viernes anterior; si es miércoles, el siguiente.
  const ds31 = diaSemana(a, 10, 31);
  f.add(ds31 === 2 ? mover(a, 10, 31, -4) : ds31 === 3 ? mover(a, 10, 31, 2) : iso(a, 10, 31));
  cache.set(a, f);
  return f;
}

export function esFeriado(fecha: string): boolean {
  return feriadosChile(Number(fecha.slice(0, 4))).has(fecha);
}

/** Sábado, domingo o feriado: un plazo que vence ese día pasa al hábil siguiente. */
export function esInhabil(fecha: string): boolean {
  const ds = new Date(`${fecha}T00:00:00Z`).getUTCDay();
  return ds === 0 || ds === 6 || esFeriado(fecha);
}
