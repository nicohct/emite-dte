/**
 * Reglas del inventario (ADR-026, etapa 2), separadas de la base para probarlas solas: el costo
 * promedio ponderado, qué documento emitido mueve stock y cuánto cuesta lo que llega por una OC.
 */

/** Stock y costo promedio de un producto antes o después de un movimiento. */
export interface Saldo {
  stock: number;
  costo: number;
}

const EPSILON = 1e-9;

const seis = (n: number): number => Math.round(n * 1e6) / 1e6;

/**
 * Aplica un movimiento al saldo. Una entrada promedia su costo con el del stock; una salida al
 * costo vigente no lo cambia; un reverso (cantidad negativa a un costo distinto del promedio)
 * descuenta su valor. Con stock en cero o negativo, la entrada fija el costo: las unidades
 * vendidas sin stock ya salieron al costo anterior.
 */
export function aplicarMovimiento(saldo: Saldo, cantidad: number, costoUnitario: number): Saldo {
  const stock = seis(saldo.stock + cantidad);
  if (cantidad > 0 && saldo.stock <= EPSILON) return { stock, costo: seis(costoUnitario) };
  if (stock <= EPSILON) return { stock, costo: saldo.costo };
  const valor = saldo.stock * saldo.costo + cantidad * costoUnitario;
  return { stock, costo: seis(Math.max(0, valor / stock)) };
}

/**
 * Suma (o resta) pesos al valor del stock sin cambiar la cantidad: el costo final de una
 * importación. Sin stock no hay sobre qué cargarlo y el costo queda igual (la diferencia ya salió
 * con lo vendido).
 */
export function aplicarValor(saldo: Saldo, valor: number): Saldo {
  if (saldo.stock <= EPSILON) return saldo;
  return { stock: saldo.stock, costo: seis(Math.max(0, saldo.costo + valor / saldo.stock)) };
}

/** Valor del stock en pesos; el stock negativo no vale menos que cero. */
export const valorDe = (s: Saldo): number => Math.round(Math.max(0, s.stock) * s.costo);

/** Facturas y boletas (nacionales y de exportación): sacan del stock al emitirse. */
export const TIPOS_SALIDA = [33, 34, 39, 41, 110];

/** Guía de despacho. */
export const TIPO_GUIA = 52;

/** Notas de crédito: la que anula (código de referencia 1) devuelve lo que sacó el documento. */
export const TIPOS_NOTA_CREDITO = [61, 112];

/**
 * Indicadores de traslado de la guía que sacan mercadería hacia otro: venta, venta por efectuar,
 * consignación, entrega gratuita y exportación. No mueven el traslado interno (5), otros
 * traslados que no son venta (6) ni la guía de devolución (7).
 */
export const TRASLADOS_QUE_SALEN = [1, 2, 3, 4, 8, 9];

interface DocumentoEmitido {
  tipoDte: number;
  indTraslado: number | null;
  /** Nota de crédito por devolución. */
  devuelveStock?: boolean;
  referencias: Array<{ tipoDocRef: string; folioRef: string; codigoRef: number | null }>;
}

export type EfectoInventario =
  | { tipo: 'salida' }
  | { tipo: 'devolucion'; documentos: Array<{ tipoDte: number; folio: number }> }
  | { tipo: 'devolucion_parcial'; documentos: Array<{ tipoDte: number; folio: number }> }
  | { tipo: 'ninguno' };

/**
 * Qué hace un documento recién emitido con el stock. La factura que cita una guía no saca de
 * nuevo (la guía ya lo hizo); la nota de crédito que anula devuelve lo que sacó cada documento
 * citado y la que es por devolución devuelve sus líneas (hasta lo que se sacó). Las demás notas
 * que corrigen montos o textos y las de débito no mueven stock.
 */
export function efectoDe(dte: DocumentoEmitido): EfectoInventario {
  if (TIPOS_SALIDA.includes(dte.tipoDte)) {
    const citaGuia = dte.referencias.some((r) => r.tipoDocRef === String(TIPO_GUIA));
    return citaGuia ? { tipo: 'ninguno' } : { tipo: 'salida' };
  }
  if (dte.tipoDte === TIPO_GUIA) {
    return dte.indTraslado !== null && TRASLADOS_QUE_SALEN.includes(dte.indTraslado)
      ? { tipo: 'salida' }
      : { tipo: 'ninguno' };
  }
  if (TIPOS_NOTA_CREDITO.includes(dte.tipoDte)) {
    const citados = (anula: boolean) =>
      dte.referencias
        .filter(
          (r) =>
            (anula ? r.codigoRef === 1 : r.codigoRef !== 1) &&
            /^\d+$/.test(r.tipoDocRef) &&
            /^\d+$/.test(r.folioRef),
        )
        .map((r) => ({ tipoDte: Number(r.tipoDocRef), folio: Number(r.folioRef) }));
    const anulados = citados(true);
    if (anulados.length > 0) return { tipo: 'devolucion', documentos: anulados };
    const devueltos = dte.devuelveStock ? citados(false) : [];
    return devueltos.length > 0
      ? { tipo: 'devolucion_parcial', documentos: devueltos }
      : { tipo: 'ninguno' };
  }
  return { tipo: 'ninguno' };
}

interface LineaCompra {
  cantidad: number;
  monto: number;
  exento: boolean;
}

/**
 * Costo unitario en pesos de cada línea de una OC: su monto neto (con el descuento de la línea y
 * su parte del descuento global, que sólo toca lo afecto) por unidad, convertido con el tipo de
 * cambio si la OC no es en pesos. El IVA no es costo: es crédito fiscal.
 */
export function costosDeCompra(
  lineas: LineaCompra[],
  descuentoGlobalMonto: number,
  tipoCambio: number,
): number[] {
  const sumaAfecta = lineas.filter((l) => !l.exento).reduce((s, l) => s + l.monto, 0);
  const factorAfecto = sumaAfecta > 0 ? (sumaAfecta - descuentoGlobalMonto) / sumaAfecta : 1;
  return lineas.map((l) => {
    if (l.cantidad <= 0) return 0;
    const factor = l.exento ? 1 : factorAfecto;
    return seis(((l.monto * factor) / l.cantidad) * tipoCambio);
  });
}
