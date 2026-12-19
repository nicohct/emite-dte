import { useState } from 'react';
import { fecha, numero, pesos } from './formato';

const MESES_CORTOS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** «2026-03» → «marzo de 2026». */
export function nombreMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[(m ?? 1) - 1]} de ${a}`;
}

/** Con qué se compara el año: el mismo tramo del anterior («enero al 26-10 de 2025») o completo. */
export function textoTramo(p: {
  anio: number;
  actual: { hasta: string };
  anterior: { hasta: string };
}): string {
  return p.actual.hasta.endsWith('-12-31')
    ? `${p.anio - 1} completo`
    : `enero al ${fecha(p.anterior.hasta).slice(0, 5)} de ${p.anio - 1}`;
}

/** Monto abreviado para ejes y cifras grandes: 12,5 M, 800 mil. */
export function compacto(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${numero(Math.round(n / 100_000) / 10)} M`;
  if (a >= 1_000) return `${numero(Math.round(n / 1_000))} mil`;
  return numero(Math.round(n));
}

/** Variación porcentual con un decimal; null si no hay base con qué comparar. */
export function variacion(actual: number, anterior: number): number | null {
  if (anterior <= 0) return null;
  return Math.round(((actual - anterior) / anterior) * 1000) / 10;
}

export function Variacion({ actual, anterior }: { actual: number; anterior: number }) {
  const v = variacion(actual, anterior);
  if (v === null) return <span className="tenue">sin base</span>;
  return (
    <span className={v >= 0 ? 'sube' : 'baja'}>
      {v >= 0 ? '▲' : '▼'} {numero(Math.abs(v))} %
    </span>
  );
}

/** Pasos «redondos» del eje: 1, 2 o 5 por una potencia de diez. */
function ticks(min: number, max: number): number[] {
  const rango = max - min || 1;
  const crudo = rango / 4;
  const potencia = 10 ** Math.floor(Math.log10(crudo));
  const paso = [1, 2, 5, 10].map((f) => f * potencia).find((p) => p >= crudo) ?? crudo;
  const desde = Math.floor(min / paso) * paso;
  const xs: number[] = [];
  for (let t = desde; t <= max + paso * 0.001; t += paso) xs.push(Math.round(t));
  if (xs[xs.length - 1]! < max) xs.push(xs[xs.length - 1]! + paso);
  return xs;
}

/** Barra con el extremo de dato redondeado (4 px) y la base recta. */
function barra(x: number, y0: number, y1: number, ancho: number): string {
  const alto = Math.abs(y1 - y0);
  if (alto < 0.5) return '';
  const r = Math.min(4, alto, ancho / 2);
  if (y1 < y0) {
    return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + ancho - r}Q${x + ancho},${y1} ${x + ancho},${y1 + r}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + ancho - r}Q${x + ancho},${y1} ${x + ancho},${y1 - r}V${y0}Z`;
}

export interface PuntoMes {
  /** AAAA-MM del año mostrado. */
  mes: string;
  actual: number;
  anterior: number;
}

const ANCHO = 720;
const ALTO = 240;
const IZQ = 64;
const DER = 8;
const ARRIBA = 10;
const ABAJO = 26;

/**
 * Columnas por mes del año junto a las del año anterior, con detalle al pasar el cursor (o con el
 * foco del teclado) y la misma información como tabla.
 */
export function BarrasMeses({
  anio,
  puntos,
  formato = pesos,
  titulo,
}: {
  anio: number;
  puntos: PuntoMes[];
  formato?: (n: number) => string;
  titulo: string;
}) {
  const [activo, setActivo] = useState<number | null>(null);
  const [tabla, setTabla] = useState(false);
  const valores = puntos.flatMap((p) => [p.actual, p.anterior]);
  const marcas = ticks(Math.min(0, ...valores), Math.max(0, ...valores));
  const min = marcas[0]!;
  const max = marcas[marcas.length - 1]!;
  const alto = ALTO - ARRIBA - ABAJO;
  const y = (v: number) => ARRIBA + ((max - v) / (max - min || 1)) * alto;
  const banda = (ANCHO - IZQ - DER) / puntos.length;
  const grosor = Math.min(18, (banda - 10) / 2);
  const base = y(0);
  const p = activo === null ? null : puntos[activo];

  return (
    <div className="grafico">
      <div className="grafico-cabecera">
        <h2>{titulo}</h2>
        <div className="leyenda">
          <span>
            <i className="muestra serie-1" /> {anio}
          </span>
          <span>
            <i className="muestra serie-2" /> {anio - 1}
          </span>
          <button className="enlace" onClick={() => setTabla((t) => !t)}>
            {tabla ? 'Ver gráfico' : 'Ver tabla'}
          </button>
        </div>
      </div>
      {tabla ? (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Mes</th>
                <th className="num">{anio}</th>
                <th className="num">{anio - 1}</th>
                <th className="num">Variación</th>
              </tr>
            </thead>
            <tbody>
              {puntos.map((q) => (
                <tr key={q.mes}>
                  <td>{nombreMes(q.mes)}</td>
                  <td className="num">{formato(q.actual)}</td>
                  <td className="num">{formato(q.anterior)}</td>
                  <td className="num">
                    <Variacion actual={q.actual} anterior={q.anterior} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="lienzo" onMouseLeave={() => setActivo(null)}>
          <svg
            viewBox={`0 0 ${ANCHO} ${ALTO}`}
            role="img"
            aria-label={`${titulo}: ${anio} frente a ${anio - 1}, por mes`}
          >
            {marcas.map((t) => (
              <g key={t}>
                <line className="rejilla-eje" x1={IZQ} x2={ANCHO - DER} y1={y(t)} y2={y(t)} />
                <text className="eje" x={IZQ - 8} y={y(t)} dy="0.32em" textAnchor="end">
                  {compacto(t)}
                </text>
              </g>
            ))}
            {puntos.map((q, i) => {
              const x = IZQ + i * banda + (banda - grosor * 2 - 2) / 2;
              return (
                <g key={q.mes}>
                  {activo === i && (
                    <rect
                      className="banda-activa"
                      x={IZQ + i * banda}
                      y={ARRIBA}
                      width={banda}
                      height={alto}
                    />
                  )}
                  <path className="serie-1" d={barra(x, base, y(q.actual), grosor)} />
                  <path
                    className="serie-2"
                    d={barra(x + grosor + 2, base, y(q.anterior), grosor)}
                  />
                  <text
                    className="eje"
                    x={IZQ + i * banda + banda / 2}
                    y={ALTO - 8}
                    textAnchor="middle"
                  >
                    {MESES_CORTOS[i]}
                  </text>
                  <rect
                    className="zona"
                    x={IZQ + i * banda}
                    y={0}
                    width={banda}
                    height={ALTO}
                    tabIndex={0}
                    aria-label={`${nombreMes(q.mes)}: ${formato(q.actual)}; ${anio - 1}: ${formato(q.anterior)}`}
                    onMouseEnter={() => setActivo(i)}
                    onFocus={() => setActivo(i)}
                    onBlur={() => setActivo(null)}
                  />
                </g>
              );
            })}
            <line className="linea-base" x1={IZQ} x2={ANCHO - DER} y1={base} y2={base} />
          </svg>
          {p && activo !== null && (
            <div
              className="globo"
              style={{
                left: `${((IZQ + (activo + 0.5) * banda) / ANCHO) * 100}%`,
                transform:
                  activo > 8 ? 'translateX(-100%)' : activo < 3 ? 'none' : 'translateX(-50%)',
              }}
            >
              <strong>{nombreMes(p.mes)}</strong>
              <span>
                <i className="muestra serie-1" /> {anio}: {formato(p.actual)}
              </span>
              <span>
                <i className="muestra serie-2" /> {anio - 1}: {formato(p.anterior)}
              </span>
              <span className="tenue">
                Variación: <Variacion actual={p.actual} anterior={p.anterior} />
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface PuntoDia {
  /** AAAA-MM-DD. */
  dia: string;
  valor: number;
  /** Texto adicional del globo (por ejemplo «3 usos»). */
  detalle?: string;
}

/**
 * Columnas por día de un mes (una serie), con detalle al pasar el cursor o con el foco, y la misma
 * información como tabla. Para el consumo de la IA (ADR-029).
 */
export function BarrasDias({
  puntos,
  formato = pesos,
  titulo,
}: {
  puntos: PuntoDia[];
  formato?: (n: number) => string;
  titulo: string;
}) {
  const [activo, setActivo] = useState<number | null>(null);
  const [tabla, setTabla] = useState(false);
  const valores = puntos.map((p) => p.valor);
  const marcas = ticks(0, Math.max(0, ...valores));
  const max = marcas[marcas.length - 1]!;
  const alto = ALTO - ARRIBA - ABAJO;
  const y = (v: number) => ARRIBA + ((max - v) / (max || 1)) * alto;
  const banda = (ANCHO - IZQ - DER) / Math.max(1, puntos.length);
  const grosor = Math.max(4, banda - 4);
  const base = y(0);
  const p = activo === null ? null : puntos[activo];
  const conDatos = puntos.filter((q) => q.valor > 0);

  return (
    <div className="grafico">
      <div className="grafico-cabecera">
        <h2>{titulo}</h2>
        <div className="leyenda">
          <button className="enlace" onClick={() => setTabla((t) => !t)}>
            {tabla ? 'Ver gráfico' : 'Ver tabla'}
          </button>
        </div>
      </div>
      {tabla ? (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Día</th>
                <th className="num">Monto</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {conDatos.map((q) => (
                <tr key={q.dia}>
                  <td>{fecha(q.dia)}</td>
                  <td className="num">{formato(q.valor)}</td>
                  <td className="tenue">{q.detalle}</td>
                </tr>
              ))}
              {conDatos.length === 0 && (
                <tr>
                  <td colSpan={3} className="tenue">
                    Sin datos este mes.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="lienzo" onMouseLeave={() => setActivo(null)}>
          <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-label={`${titulo}, por día`}>
            {marcas.map((t) => (
              <g key={t}>
                <line className="rejilla-eje" x1={IZQ} x2={ANCHO - DER} y1={y(t)} y2={y(t)} />
                <text className="eje" x={IZQ - 8} y={y(t)} dy="0.32em" textAnchor="end">
                  {formato(t)}
                </text>
              </g>
            ))}
            {puntos.map((q, i) => {
              const x = IZQ + i * banda + (banda - grosor) / 2;
              const numeroDia = Number(q.dia.slice(-2));
              return (
                <g key={q.dia}>
                  {activo === i && (
                    <rect
                      className="banda-activa"
                      x={IZQ + i * banda}
                      y={ARRIBA}
                      width={banda}
                      height={alto}
                    />
                  )}
                  <path className="serie-1" d={barra(x, base, y(q.valor), grosor)} />
                  {(numeroDia === 1 || numeroDia % 5 === 0) && (
                    <text
                      className="eje"
                      x={IZQ + i * banda + banda / 2}
                      y={ALTO - 8}
                      textAnchor="middle"
                    >
                      {numeroDia}
                    </text>
                  )}
                  <rect
                    className="zona"
                    x={IZQ + i * banda}
                    y={0}
                    width={banda}
                    height={ALTO}
                    tabIndex={0}
                    aria-label={`${fecha(q.dia)}: ${formato(q.valor)}${q.detalle ? `, ${q.detalle}` : ''}`}
                    onMouseEnter={() => setActivo(i)}
                    onFocus={() => setActivo(i)}
                    onBlur={() => setActivo(null)}
                  />
                </g>
              );
            })}
            <line className="linea-base" x1={IZQ} x2={ANCHO - DER} y1={base} y2={base} />
          </svg>
          {p && activo !== null && (
            <div
              className="globo"
              style={{
                left: `${((IZQ + (activo + 0.5) * banda) / ANCHO) * 100}%`,
                transform:
                  activo > puntos.length * 0.7
                    ? 'translateX(-100%)'
                    : activo < puntos.length * 0.25
                      ? 'none'
                      : 'translateX(-50%)',
              }}
            >
              <strong>{fecha(p.dia)}</strong>
              <span>{formato(p.valor)}</span>
              {p.detalle && <span className="tenue">{p.detalle}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Años que se pueden elegir: desde el primero con datos (o cinco atrás) hasta el actual. */
export function SelectorAnio({
  anio,
  desde,
  alCambiar,
}: {
  anio: number;
  desde?: number;
  alCambiar: (anio: number) => void;
}) {
  const actual = new Date().getFullYear();
  const primero = Math.min(desde ?? actual - 5, anio);
  const anios = Array.from({ length: actual - primero + 1 }, (_, i) => actual - i);
  return (
    <label>
      Año{' '}
      <select value={anio} onChange={(e) => alCambiar(Number(e.target.value))}>
        {anios.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
    </label>
  );
}
