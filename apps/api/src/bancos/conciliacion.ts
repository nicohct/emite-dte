import { normalizar } from './lectores';

/**
 * Motor de conciliación: para un movimiento del banco, sugiere con qué cruzarlo
 * y con cuánta seguridad. Puro: recibe el movimiento, los documentos abiertos, los pagos ya
 * registrados sin movimiento y las reglas aprendidas, y devuelve las sugerencias ordenadas.
 */

const DIA = 86_400_000;
const dias = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DIA);

export interface MovimientoAConciliar {
  id: string;
  fecha: string;
  glosa: string;
  documento: string | null;
  /** Abono positivo, cargo negativo. */
  monto: number;
}

export interface DocumentoAbierto {
  id: string;
  sentido: 'cobro' | 'pago';
  tipoDte: number;
  folio: number;
  fechaEmision: string;
  vencimiento: string;
  saldo: number;
  contraparte: { id: string | null; rut: string | null; razonSocial: string };
}

export interface PagoSinMovimiento {
  id: string;
  sentido: 'cobro' | 'pago';
  fecha: string;
  monto: number;
  cuentaId: string | null;
  contraparte: string | null;
}

export interface Regla {
  id: string;
  patron: string;
  sentido: string;
  accion: 'gasto' | 'traspaso' | 'ignorar';
  categoria: string | null;
  descripcion: string | null;
  cuentaDestinoId: string | null;
}

export type Sugerencia =
  | {
      tipo: 'documentos';
      puntaje: number;
      motivos: string[];
      documentos: Array<{ id: string; monto: number }>;
      contraparte: string;
    }
  | { tipo: 'pago'; puntaje: number; motivos: string[]; pagoId: string }
  | { tipo: 'regla'; puntaje: number; motivos: string[]; regla: Regla };

/** Palabras de la razón social que no distinguen a nadie. */
const COMUNES = new Set([
  'spa',
  'ltda',
  'limitada',
  'sociedad',
  'comercial',
  'empresa',
  'empresas',
  'servicios',
  'inversiones',
  'chile',
  'sa',
  'eirl',
  'y',
  'de',
  'del',
  'la',
  'las',
  'los',
  'compania',
  'cia',
]);

/** Glosa sin tildes, en minúsculas, sin números ni signos: base de las reglas aprendidas. */
export function patronDe(glosa: string): string {
  return normalizar(glosa)
    .replace(/[^a-z ]/g, ' ')
    .replace(/\b[a-z]\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/** El RUT sin puntos ni dígito verificador (7 u 8 dígitos) aparece en la glosa. */
function rutEnGlosa(rut: string | null, glosa: string): boolean {
  if (!rut) return false;
  const cuerpo = rut
    .replace(/[^\dkK-]/g, '')
    .split('-')[0]!
    .replace(/\D/g, '');
  if (cuerpo.length < 7) return false;
  return glosa.replace(/[.\s-]/g, '').includes(cuerpo);
}

function nombreEnGlosa(razonSocial: string, glosa: string): boolean {
  const g = ` ${normalizar(glosa)} `;
  return normalizar(razonSocial)
    .split(' ')
    .filter((p) => p.length >= 4 && !COMUNES.has(p))
    .some((p) => g.includes(` ${p} `));
}

function folioEnGlosa(folio: number, m: MovimientoAConciliar): boolean {
  if (m.documento && m.documento.replace(/^0+/, '') === String(folio)) return true;
  return new RegExp(`(^|\\D)0*${folio}(\\D|$)`).test(m.glosa);
}

/** Puntaje de 0 a 100 de un documento para un movimiento, con los motivos. */
export function puntuarDocumento(
  m: MovimientoAConciliar,
  d: DocumentoAbierto,
  monto: number,
): { puntaje: number; motivos: string[] } {
  const motivos: string[] = [];
  let p = 0;
  if (d.saldo === monto) {
    p += 50;
    motivos.push('mismo monto');
  } else if (monto < d.saldo) {
    p += 15;
    motivos.push('abono parcial');
  }
  const distancia = Math.abs(dias(m.fecha) - dias(d.vencimiento));
  if (distancia <= 3) {
    p += 15;
    motivos.push('cerca del vencimiento');
  } else if (distancia <= 15) p += 8;
  if (dias(d.fechaEmision) > dias(m.fecha)) p -= 30;
  if (rutEnGlosa(d.contraparte.rut, m.glosa)) {
    p += 25;
    motivos.push('RUT en la glosa');
  } else if (nombreEnGlosa(d.contraparte.razonSocial, m.glosa)) {
    p += 15;
    motivos.push('nombre en la glosa');
  }
  if (folioEnGlosa(d.folio, m)) {
    p += 15;
    motivos.push('folio en la glosa');
  }
  return { puntaje: Math.max(0, Math.min(100, p)), motivos };
}

/**
 * Combinaciones de 2 a 4 documentos de una misma contraparte cuyo saldo suma el monto (un abono
 * que paga varias facturas). Limitada para no explotar con muchos documentos.
 */
function combinaciones(docs: DocumentoAbierto[], monto: number): DocumentoAbierto[][] {
  const salida: DocumentoAbierto[][] = [];
  const lista = docs.filter((d) => d.saldo < monto).slice(0, 15);
  const buscar = (desde: number, elegidos: DocumentoAbierto[], suma: number) => {
    if (salida.length >= 3) return;
    if (suma === monto && elegidos.length >= 2) {
      salida.push([...elegidos]);
      return;
    }
    if (elegidos.length === 4 || suma >= monto) return;
    for (let i = desde; i < lista.length; i++) {
      elegidos.push(lista[i]!);
      buscar(i + 1, elegidos, suma + lista[i]!.saldo);
      elegidos.pop();
    }
  };
  buscar(0, [], 0);
  return salida;
}

/** Las mejores sugerencias (hasta 5) para un movimiento, de mayor a menor puntaje. */
export function sugerir(
  m: MovimientoAConciliar,
  documentos: DocumentoAbierto[],
  pagos: PagoSinMovimiento[],
  reglas: Regla[],
  cuentaId: string,
): Sugerencia[] {
  const sentido = m.monto > 0 ? 'cobro' : 'pago';
  const monto = Math.abs(m.monto);
  const glosa = patronDe(m.glosa);
  const salida: Sugerencia[] = [];

  for (const r of reglas) {
    if (r.sentido === (m.monto > 0 ? 'abono' : 'cargo') && r.patron && glosa.includes(r.patron)) {
      salida.push({ tipo: 'regla', puntaje: 90, motivos: ['regla aprendida'], regla: r });
    }
  }

  for (const p of pagos) {
    if (p.sentido !== sentido || p.monto !== monto) continue;
    if (p.cuentaId && p.cuentaId !== cuentaId) continue;
    const distancia = Math.abs(dias(m.fecha) - dias(p.fecha));
    if (distancia > 10) continue;
    salida.push({
      tipo: 'pago',
      puntaje: 85 - distancia * 2,
      motivos: [
        'ya registrado',
        'mismo monto',
        distancia === 0 ? 'misma fecha' : `${distancia} día(s) de diferencia`,
      ],
      pagoId: p.id,
    });
  }

  const delSentido = documentos.filter((d) => d.sentido === sentido && d.saldo > 0);
  for (const d of delSentido) {
    if (d.saldo !== monto && monto > d.saldo) continue;
    const r = puntuarDocumento(m, d, monto);
    if (r.puntaje < 30) continue;
    salida.push({
      tipo: 'documentos',
      puntaje: r.puntaje,
      motivos: r.motivos,
      documentos: [{ id: d.id, monto: Math.min(monto, d.saldo) }],
      contraparte: d.contraparte.razonSocial,
    });
  }

  // Varias facturas de una misma contraparte pagadas en un abono.
  const porContraparte = new Map<string, DocumentoAbierto[]>();
  for (const d of delSentido) {
    const clave = d.contraparte.id ?? d.contraparte.rut ?? d.contraparte.razonSocial;
    porContraparte.set(clave, [...(porContraparte.get(clave) ?? []), d]);
  }
  for (const docs of porContraparte.values()) {
    if (docs.length < 2) continue;
    for (const combo of combinaciones(docs, monto)) {
      const c = combo[0]!.contraparte;
      const motivos = ['suma de varias facturas'];
      let p = 45;
      if (rutEnGlosa(c.rut, m.glosa)) {
        p += 25;
        motivos.push('RUT en la glosa');
      } else if (nombreEnGlosa(c.razonSocial, m.glosa)) {
        p += 15;
        motivos.push('nombre en la glosa');
      }
      salida.push({
        tipo: 'documentos',
        puntaje: p,
        motivos,
        documentos: combo.map((d) => ({ id: d.id, monto: d.saldo })),
        contraparte: c.razonSocial,
      });
    }
  }

  return salida.sort((a, b) => b.puntaje - a.puntaje).slice(0, 5);
}
