import { Injectable, Logger } from '@nestjs/common';
import { PortalSiiError, conPortalSii, type Receptor } from '@emite-dte/dte-core';
import { TIPOS_DTE, formatearRut } from '@emite-dte/shared';
import { exigirEmisor } from '../auth/contexto';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { EmisoresService } from '../emisores/emisores.service';
import { EmpresasService } from '../empresas/empresas.service';
import { IaNoDisponibleError, IaService } from '../ia/ia.service';
import { clienteAnthropic, describirErrorDeUso } from '../ia/proveedores';
import { AgenteRut, esPersonaNatural } from './agente-rut';
import {
  combinarFuentes,
  conCaracteresPerdidos,
  datosDesdeSimpleApi,
  datosDesdeXmlRecibido,
  incompleto,
  type DatosContribuyente,
  type DatosParciales,
  type ParteContribuyente,
  type RespuestaSimpleApiRut,
} from './contribuyentes';

/** Cuánto se recuerda una respuesta remota: el SII cambia poco y el proveedor cobra por consulta. */
const VIGENCIA_SII_MS = 12 * 60 * 60 * 1000;
const VIGENCIA_EXTERNO_MS = 7 * 24 * 60 * 60 * 1000;
/** Recibidos más recientes de un RUT entre los que se busca uno con el texto intacto. */
const RECIBIDOS_REVISADOS = 5;
/** SimpleAPI avisa que con las colas del SII puede pasar el minuto y medio. */
const TIMEOUT_EXTERNO_MS = 120_000;

interface Recordado {
  hasta: number;
  parte: ParteContribuyente | null;
}

function nombreDoc(tipo: number, folio: number, fecha: Date): string {
  const nombre = TIPOS_DTE[tipo as keyof typeof TIPOS_DTE] ?? `DTE ${tipo}`;
  return `${nombre} N° ${folio} del ${fecha.toISOString().slice(0, 10)}`;
}

/**
 * Autocompletado por RUT (ADR-027). Primero lo propio (la ficha, los XML recibidos de ese RUT, lo
 * que se le emitió); luego la ficha pública del SII con el certificado del emisor (razón social y
 * casilla de intercambio). Con `externo`, lo que falte se busca en la web con el agente (sólo
 * empresas, a través de `IaService`: clave, límites y registro del gasto, ADR-029) y, si sigue
 * faltando, en SimpleAPI.
 */
@Injectable()
export class ContribuyentesService {
  private readonly log = new Logger('Autocompletado');
  private readonly recordados = new Map<string, Recordado>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly emisores: EmisoresService,
    private readonly empresas: EmpresasService,
    private readonly ia: IaService,
  ) {}

  /**
   * Hay a quién preguntarle afuera por ese RUT: el agente (con clave y dentro de sus límites; no
   * busca personas naturales) o SimpleAPI. Si no, el motivo para mostrarlo.
   */
  async externoDisponible(rut: string): Promise<{ ok: boolean; motivo: string | null }> {
    if (this.config.valores.SIMPLEAPI_RUT_KEY) return { ok: true, motivo: null };
    if (esPersonaNatural(rut)) return { ok: false, motivo: null };
    const d = await this.ia.disponible('autocompletado_rut');
    return d.ok ? { ok: true, motivo: null } : { ok: false, motivo: d.motivo };
  }

  async autocompletar(
    emisorId: string,
    rutEntrada: string,
    opciones: { sii: boolean; externo: boolean },
  ): Promise<DatosContribuyente> {
    exigirEmisor(emisorId);
    const rut = formatearRut(rutEntrada);
    const externo = await this.externoDisponible(rut);
    const externoDisponible = externo.ok;
    const externoMotivo = externo.motivo;

    const empresa = await this.empresas.porRut(emisorId, rut).catch(() => null);
    if (empresa) {
      // Ya está en la base: no se consulta afuera; la interfaz ofrece usar esa ficha.
      const dir = empresa.direcciones[0];
      return combinarFuentes(
        rut,
        [
          {
            fuente: 'empresa',
            referencia: 'Ficha registrada',
            datos: {
              razonSocial: empresa.razonSocial,
              giro: empresa.giro,
              direccion: dir?.direccion,
              comuna: dir?.comuna,
              ciudad: dir?.ciudad,
              correoIntercambio: empresa.emailDte,
            },
          },
        ],
        { empresaId: empresa.id, externoDisponible, externoMotivo },
      );
    }

    const partes = await this.partesPropias(emisorId, rut);
    const avisos: string[] = [];
    let datos = combinarFuentes(rut, partes);
    if (opciones.sii && (!datos.razonSocial || !datos.correoIntercambio)) {
      const parte = await this.fichaSii(emisorId, rut).catch((e: unknown) => {
        avisos.push(`SII: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      });
      if (parte) partes.push(parte);
      datos = combinarFuentes(rut, partes);
    }
    if (opciones.externo && !esPersonaNatural(rut) && incompleto(datos)) {
      const parte = await this.buscarEnLaWeb(emisorId, rut).catch((e: unknown) => {
        avisos.push(
          e instanceof IaNoDisponibleError
            ? `Búsqueda web pausada: ${e.message}`
            : `Búsqueda web: ${describirErrorDeUso(e)}`,
        );
        return null;
      });
      if (parte) partes.push(parte);
      datos = combinarFuentes(rut, partes);
    }
    if (opciones.externo && this.config.valores.SIMPLEAPI_RUT_KEY && incompleto(datos)) {
      const parte = await this.simpleApi(rut).catch((e: unknown) => {
        avisos.push(`Proveedor externo: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      });
      if (parte) partes.push(parte);
    }
    return combinarFuentes(rut, partes, { avisos, externoDisponible, externoMotivo });
  }

  /** El último documento recibido de ese RUT y el último que se le emitió (el historial incluido). */
  private async partesPropias(emisorId: string, rut: string): Promise<ParteContribuyente[]> {
    const [recibidos, emitido] = await Promise.all([
      this.prisma.cliente.dteRecibido.findMany({
        where: { emisorId, rutEmisor: rut },
        orderBy: { fechaEmision: 'desc' },
        take: RECIBIDOS_REVISADOS,
        select: { tipoDte: true, folio: true, fechaEmision: true, xmlDte: true },
      }),
      this.prisma.cliente.dte.findFirst({
        where: { emisorId, folio: { not: null }, receptorSnapshot: { path: ['rut'], equals: rut } },
        orderBy: { fechaEmision: 'desc' },
        select: { tipoDte: true, folio: true, fechaEmision: true, receptorSnapshot: true },
      }),
    ]);
    const partes: ParteContribuyente[] = [];
    const leidos = recibidos
      .map((r) => ({ r, datos: datosDesdeXmlRecibido(r.xmlDte) }))
      .filter((x): x is { r: (typeof recibidos)[number]; datos: DatosParciales } => !!x.datos);
    // La copia del respaldo del SII trae «?» en vez de las tildes: mejor uno que llegó entero.
    const elegido = leidos.find((x) => !conCaracteresPerdidos(x.datos)) ?? leidos[0];
    if (elegido) {
      const { r: recibido, datos: delXml } = elegido;
      partes.push({
        fuente: 'recibido',
        referencia: `${nombreDoc(recibido.tipoDte, recibido.folio, recibido.fechaEmision)} (recibido)`,
        datos: delXml,
      });
    }
    if (emitido?.folio) {
      const s = emitido.receptorSnapshot as unknown as Receptor;
      partes.push({
        fuente: 'emitido',
        referencia: `${nombreDoc(emitido.tipoDte, emitido.folio, emitido.fechaEmision)} (emitido)`,
        datos: {
          razonSocial: s.razonSocial,
          giro: s.giro,
          direccion: s.direccion,
          comuna: s.comuna,
          ciudad: s.ciudad,
          correoIntercambio: s.correo,
        },
      });
    }
    return partes;
  }

  /** Ficha de contribuyente autorizado (`ce_consulta_e`): razón social y casilla de intercambio. */
  private async fichaSii(emisorId: string, rut: string): Promise<ParteContribuyente | null> {
    const emisor = await this.prisma.cliente.emisor.findUniqueOrThrow({ where: { id: emisorId } });
    return this.recordar(`sii:${emisor.ambiente}:${rut}`, VIGENCIA_SII_MS, async () => {
      const { pfx, clave } = await this.emisores.pfxActivo(emisorId);
      try {
        const ficha = await conPortalSii(pfx, clave, (portal) =>
          portal.contribuyenteAutorizado(rut, emisor.ambiente),
        );
        if (!ficha) return null;
        return {
          fuente: 'sii',
          referencia: 'Ficha de contribuyente autorizado del SII',
          datos: { razonSocial: ficha.razonSocial, correoIntercambio: ficha.correoIntercambio },
        };
      } catch (error) {
        if (error instanceof PortalSiiError) throw new Error(error.mensajePortal ?? error.message);
        throw error;
      }
    });
  }

  /**
   * El agente (Haiku y, si no encuentra, Sonnet), a través de `IaService`: comprueba la clave y
   * los límites antes de llamar y registra lo que gastó cada modelo. Una respuesta recordada no
   * vuelve a pasar por el servicio ni cuesta.
   */
  private buscarEnLaWeb(emisorId: string, rut: string): Promise<ParteContribuyente | null> {
    return this.recordar(`agente:${rut}`, VIGENCIA_EXTERNO_MS, () =>
      this.ia.ejecutar(
        { funcion: 'autocompletado_rut', emisorId, referencia: rut },
        async (acceso) => {
          const { parte, usos } = await new AgenteRut(clienteAnthropic(acceso)).buscar(rut);
          return { resultado: parte, usos, sinDatos: !parte };
        },
      ),
    );
  }

  /** SimpleAPI-RUT: `GET {url}/v2/{rut}` con la API key en `Authorization`. 400: el RUT no existe. */
  private simpleApi(rut: string): Promise<ParteContribuyente | null> {
    const { SIMPLEAPI_RUT_KEY: clave, SIMPLEAPI_RUT_URL: url } = this.config.valores;
    return this.recordar(`externo:${rut}`, VIGENCIA_EXTERNO_MS, async () => {
      const respuesta = await fetch(`${url.replace(/\/$/, '')}/v2/${encodeURIComponent(rut)}`, {
        headers: { Authorization: clave ?? '', Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_EXTERNO_MS),
      });
      if (respuesta.status === 400) return null;
      if (!respuesta.ok) {
        const texto = (await respuesta.text().catch(() => '')).slice(0, 200);
        throw new Error(`respondió ${respuesta.status}${texto ? `: ${texto}` : ''}`);
      }
      const datos: DatosParciales = datosDesdeSimpleApi(
        (await respuesta.json()) as RespuestaSimpleApiRut,
      );
      return { fuente: 'externo', referencia: 'SimpleAPI-RUT', datos };
    });
  }

  /** Recuerda en memoria la respuesta remota (también «no existe»); los errores no se recuerdan. */
  private async recordar(
    clave: string,
    vigenciaMs: number,
    consultar: () => Promise<ParteContribuyente | null>,
  ): Promise<ParteContribuyente | null> {
    const ahora = Date.now();
    const previo = this.recordados.get(clave);
    if (previo && previo.hasta > ahora) return previo.parte;
    const parte = await consultar();
    if (this.recordados.size > 5000) this.recordados.clear();
    this.recordados.set(clave, { hasta: ahora + vigenciaMs, parte });
    return parte;
  }
}
