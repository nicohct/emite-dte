import type { MovimientoLeido } from './lectores';

/**
 * Conector opcional con Fintoc. Fintoc agrega cuentas de bancos chilenos y
 * entrega sus movimientos por API; cada instalación contrata su propio plan y pone su clave secreta
 * en `FINTOC_SECRET_KEY`. Sin esa variable el conector no existe: las cartolas se suben a mano.
 *
 * Se usa sólo `GET /v1/accounts/{id}/movements` con el link token de la cuenta. No se probó contra
 * la API real (no se abrió una cuenta en Fintoc): al activarlo, revise la documentación de Fintoc
 * por si cambió el signo de `amount` o los nombres de los campos.
 */

export const FINTOC_API = 'https://api.fintoc.com/v1';

/** Lo que se usa de un movimiento de Fintoc. */
export interface MovimientoFintoc {
  id: string;
  amount: number;
  currency?: string;
  description?: string | null;
  post_date?: string | null;
  transaction_date?: string | null;
  type?: 'inbound' | 'outbound' | 'other' | string;
  reference_id?: string | null;
  comment?: string | null;
  sender_account?: { holder_id?: string | null; holder_name?: string | null } | null;
  recipient_account?: { holder_id?: string | null; holder_name?: string | null } | null;
}

export class ErrorFintoc extends Error {
  constructor(
    message: string,
    readonly estado?: number,
  ) {
    super(message);
  }
}

/**
 * Movimientos de Fintoc a movimientos de cartola: el monto con signo (abono positivo), la fecha
 * contable y una glosa con la descripción y la contraparte (su RUT ayuda a conciliar).
 */
export function deFintoc(movs: MovimientoFintoc[]): MovimientoLeido[] {
  return movs
    .filter((m) => (m.currency ?? 'CLP') === 'CLP' && Number.isFinite(m.amount) && m.amount !== 0)
    .map((m) => {
      const entra = m.type === 'inbound' ? true : m.type === 'outbound' ? false : m.amount > 0;
      const contraparte = entra ? m.sender_account : m.recipient_account;
      const glosa = [m.description, contraparte?.holder_name, contraparte?.holder_id, m.comment]
        .filter((x): x is string => !!x && x.trim() !== '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      const fecha = (m.post_date ?? m.transaction_date ?? '').slice(0, 10);
      return {
        fecha,
        glosa: glosa.slice(0, 300) || '(sin glosa)',
        documento: m.reference_id ? String(m.reference_id).slice(0, 60) : null,
        monto: Math.round(Math.abs(m.amount)) * (entra ? 1 : -1),
        saldo: null,
      };
    })
    .filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.fecha))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Cliente mínimo de la API de Fintoc, con `fetch` inyectable para las pruebas. */
export class ClienteFintoc {
  constructor(
    private readonly secretKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /** Movimientos entre dos fechas (AAAA-MM-DD), de a 300 por página, hasta 20 páginas. */
  async movimientos(
    accountId: string,
    linkToken: string,
    desde: string,
    hasta: string,
  ): Promise<MovimientoFintoc[]> {
    const todos: MovimientoFintoc[] = [];
    for (let pagina = 1; pagina <= 20; pagina++) {
      const url = new URL(`${FINTOC_API}/accounts/${encodeURIComponent(accountId)}/movements`);
      url.searchParams.set('link_token', linkToken);
      url.searchParams.set('since', desde);
      url.searchParams.set('until', hasta);
      url.searchParams.set('per_page', '300');
      url.searchParams.set('page', String(pagina));
      let r: Response;
      try {
        r = await this.fetchImpl(url, {
          headers: { Authorization: this.secretKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e) {
        throw new ErrorFintoc(
          `No se pudo conectar con Fintoc: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      if (!r.ok) {
        const cuerpo = (await r.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new ErrorFintoc(
          `Fintoc respondió ${r.status}${cuerpo?.error?.message ? `: ${cuerpo.error.message}` : ''}`,
          r.status,
        );
      }
      const lote = (await r.json()) as MovimientoFintoc[];
      if (!Array.isArray(lote))
        throw new ErrorFintoc('Fintoc respondió algo que no es una lista de movimientos');
      todos.push(...lote);
      if (lote.length < 300) break;
    }
    return todos;
  }
}
