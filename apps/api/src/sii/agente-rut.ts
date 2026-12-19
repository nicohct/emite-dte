/**
 * Agente de autocompletado por RUT (ADR-027): Claude busca el RUT en la web con la búsqueda
 * integrada de la API (ubicada en Chile), lee a lo más dos fichas y entrega los datos con una
 * herramienta de esquema estricto. Haiku 5.5 primero; Sonnet 5.5 sólo si Haiku no encontró la
 * razón social. Medido contra los XML de 37 proveedores: ninguna razón social equivocada, ~US$0,03
 * por RUT con Haiku.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { DatosParciales, ParteContribuyente } from './contribuyentes';

const MODELO = 'claude-haiku-5-5';
const MODELO_RESPALDO = 'claude-sonnet-5-5';
/** Vueltas de la conversación (búsquedas, lecturas, pausas del servidor) antes de rendirse. */
const MAX_VUELTAS = 6;

/** Lo que entrega el modelo con `entregar_datos`. */
export interface EntregaAgente {
  razonSocial: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  fuentes: Array<{ campo: string; url: string }>;
  confianza: 'alta' | 'media' | 'baja';
}

/** Lo que consumió cada modelo, en la forma que registra `IaService` (ADR-029). */
export interface UsoAgente {
  modelo: string;
  entrada: number;
  salida: number;
  cacheLectura: number;
  cacheEscritura: number;
  busquedas: number;
  ms: number;
}

const ESQUEMA = {
  type: 'object',
  properties: {
    razonSocial: { type: ['string', 'null'] },
    giro: { type: ['string', 'null'] },
    direccion: { type: ['string', 'null'], description: 'Calle y número, sin la comuna' },
    comuna: { type: ['string', 'null'] },
    ciudad: { type: ['string', 'null'] },
    fuentes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { campo: { type: 'string' }, url: { type: 'string' } },
        required: ['campo', 'url'],
        additionalProperties: false,
      },
    },
    confianza: { type: 'string', enum: ['alta', 'media', 'baja'] },
  },
  required: ['razonSocial', 'giro', 'direccion', 'comuna', 'ciudad', 'fuentes', 'confianza'],
  additionalProperties: false,
};

const REGLAS = `Datos tributarios de una empresa chilena a partir de su RUT, para llenar la ficha de un cliente en un facturador.
- Usa sólo lo que aparece en los resultados de búsqueda o en las páginas que leas; si un dato no aparece, déjalo en null. No lo deduzcas ni lo completes de memoria.
- Un resultado cuenta sólo si menciona exactamente ese RUT junto al dato.
- giro: la actividad económica o giro declarado (por ejemplo «VENTA AL POR MAYOR DE ...»), no un eslogan.
- direccion: calle y número (con oficina o bodega si aparece), sin la comuna. comuna aparte.
- Si las fuentes se contradicen, prefiere documentos oficiales o de transparencia (SII, Diario Oficial, municipios, Mercado Público, hospitales, ministerios) y luego el sitio de la propia empresa, antes que directorios.
- Si un resultado parece la ficha de ese RUT pero el fragmento no trae giro o dirección, ábrelo con web_fetch (a lo más dos páginas).
- fuentes: una entrada por dato con la URL de donde salió.
- confianza: alta si razón social y dirección salen de al menos una fuente oficial o de la empresa; baja si sólo hay directorios o datos parciales.`;

export function rutConPuntos(rut: string): string {
  const [cuerpo, dv] = rut.split('-');
  return `${cuerpo!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}

/**
 * Bajo 50 millones el RUT es de una persona natural. Con ella no se busca: los sitios que la
 * encuentran por RUT exponen datos personales (Ley 19.628 y Ley 21.719).
 */
export function esPersonaNatural(rut: string): boolean {
  return Number(rut.split('-')[0]) < 50_000_000;
}

/** La entrega del modelo como fuente del autocompletado; `null` si no trae la razón social. */
export function parteDesdeAgente(e: EntregaAgente, modelo: string): ParteContribuyente | null {
  const texto = (v: string | null) =>
    v && v.trim() && v.trim().toLowerCase() !== 'null' ? v : null;
  const datos: DatosParciales = {
    razonSocial: texto(e.razonSocial),
    giro: texto(e.giro),
    direccion: texto(e.direccion),
    comuna: texto(e.comuna),
    ciudad: texto(e.ciudad),
  };
  if (!datos.razonSocial) return null;
  const enlaces = e.fuentes.filter((f) => /^https?:\/\/[^\s]+$/.test(f.url));
  return {
    fuente: 'agente',
    referencia: `Búsqueda web (${modelo === MODELO ? 'Haiku' : 'Sonnet'}, confianza ${e.confianza})`,
    datos,
    // Una URL por página, con los datos que salieron de ella.
    enlaces: [...new Set(enlaces.map((f) => f.url))].map((url) => ({
      url,
      campos: enlaces.filter((f) => f.url === url).map((f) => f.campo),
    })),
  };
}

export class AgenteRut {
  /** El cliente lo entrega `IaService` (ADR-029): clave guardada, límites y registro del uso. */
  constructor(private readonly cliente: Anthropic) {}

  /** Haiku y, si no encontró la razón social, Sonnet. */
  async buscar(rut: string): Promise<{ parte: ParteContribuyente | null; usos: UsoAgente[] }> {
    const usos: UsoAgente[] = [];
    for (const modelo of [MODELO, MODELO_RESPALDO]) {
      const { entrega, uso } = await this.conModelo(rut, modelo);
      usos.push(uso);
      const parte = entrega ? parteDesdeAgente(entrega, modelo) : null;
      if (parte) return { parte, usos };
    }
    return { parte: null, usos };
  }

  private async conModelo(
    rut: string,
    modelo: string,
  ): Promise<{ entrega: EntregaAgente | null; uso: UsoAgente }> {
    const inicio = Date.now();
    const uso: UsoAgente = {
      modelo,
      entrada: 0,
      salida: 0,
      cacheLectura: 0,
      cacheEscritura: 0,
      busquedas: 0,
      ms: 0,
    };
    const herramientas: Anthropic.Beta.BetaToolUnion[] = [
      {
        type: 'web_search_20250305',
        name: 'web_search',
        max_uses: 4,
        user_location: { type: 'approximate', country: 'CL', timezone: 'America/Santiago' },
      },
      // El fragmento del buscador suele traer la razón social pero no el giro ni la calle.
      { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 2, max_content_tokens: 6000 },
      {
        name: 'entregar_datos',
        description: 'Entrega los datos encontrados del contribuyente. Llámala una vez, al final.',
        strict: true,
        input_schema: ESQUEMA as Anthropic.Beta.BetaTool.InputSchema,
      },
    ];
    const mensajes: Anthropic.Beta.BetaMessageParam[] = [
      {
        role: 'user',
        content: `Busca en la web el RUT ${rutConPuntos(rut)} (también puede aparecer como ${rut}) y entrega con entregar_datos la razón social, el giro, la dirección, la comuna y la ciudad.`,
      },
    ];
    let entrega: EntregaAgente | null = null;
    for (let vuelta = 0; vuelta < MAX_VUELTAS && !entrega; vuelta++) {
      const resp = await this.cliente.beta.messages.create({
        model: modelo,
        max_tokens: 8000,
        system: REGLAS,
        output_config: { effort: 'low' },
        tools: herramientas,
        messages: mensajes,
        // Sonnet 5.5 puede declinar por sus clasificadores: el servidor reintenta con otro modelo.
        ...(modelo === MODELO_RESPALDO
          ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
          : {}),
      });
      uso.entrada += resp.usage.input_tokens;
      uso.cacheLectura += resp.usage.cache_read_input_tokens ?? 0;
      uso.cacheEscritura += resp.usage.cache_creation_input_tokens ?? 0;
      uso.salida += resp.usage.output_tokens;
      uso.busquedas += resp.usage.server_tool_use?.web_search_requests ?? 0;
      if (resp.stop_reason === 'refusal') break;
      const bloque = resp.content.find(
        (b): b is Anthropic.Beta.BetaToolUseBlock =>
          b.type === 'tool_use' && b.name === 'entregar_datos',
      );
      if (bloque) {
        entrega = bloque.input as EntregaAgente;
        break;
      }
      mensajes.push({ role: 'assistant', content: resp.content });
      if (resp.stop_reason === 'pause_turn') continue;
      // Terminó sin entregar: se le pide una vez más, con lo que ya encontró.
      mensajes.push({
        role: 'user',
        content: 'Entrega ahora lo encontrado con entregar_datos (null en lo que no apareció).',
      });
    }
    uso.ms = Date.now() - inicio;
    return { entrega, uso };
  }
}
