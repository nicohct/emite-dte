import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { Alcance } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import {
  esquemaCorreo,
  esquemaDescarte,
  esquemaDte,
  esquemaEdicion,
  esquemaFiltroDtes,
} from './dtes.schemas';
import { DtesService } from './dtes.service';
import { IdempotenciaService, type Respuesta } from './idempotencia';

/**
 * Responde el JSON que guardó la idempotencia, como texto: la primera respuesta y sus repeticiones
 * son idénticas byte a byte. Una repetición lo dice en el header `Idempotent-Replayed`.
 */
function responder(res: Response, r: Respuesta): string {
  res.status(r.status);
  res.type('application/json');
  if (r.repetida) res.setHeader('Idempotent-Replayed', 'true');
  return r.cuerpo;
}

@Controller('dtes')
export class DtesController {
  constructor(
    private readonly dtes: DtesService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  /** `?emisorId=&tipo=&estado=a,b&receptor_id=&q=&folio=&desde=&hasta=&limit=&cursor=` */
  @Get()
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.dtes.listar(validar(esquemaFiltroDtes, query), validar(esquemaPaginacion, query));
  }

  /** Totales de lo filtrado (las notas de crédito restan), con los mismos parámetros que el listado. */
  @Get('resumen')
  @Alcance('dte:leer')
  resumen(@Query() query: Record<string, string>) {
    return this.dtes.resumen(validar(esquemaFiltroDtes, query));
  }

  /** CSV de lo filtrado, con los mismos parámetros que el listado. */
  @Get('exportar')
  @Alcance('dte:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.dtes.exportarCsv(validar(esquemaFiltroDtes, query));
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="documentos.csv"',
    });
  }

  /**
   * Exige `Idempotency-Key`: el mismo valor devuelve el mismo documento (docs/05). Responde como
   * `GET /dtes/{id}`, sin los XML (van por `/xml`).
   */
  @Post()
  @Alcance('dte:emitir')
  async crear(
    @Body() cuerpo: unknown,
    @Headers('idempotency-key') clave: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const datos = validar(esquemaDte, cuerpo);
    const r = await this.idempotencia.ejecutar(
      { clave, operacion: 'crear_dte', emisorId: datos.emisorId, cuerpo },
      async (ejecucion) => this.dtes.detalle((await this.dtes.crear(datos, ejecucion)).id),
    );
    return responder(res, r);
  }

  @Get(':id')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.dtes.detalle(id);
  }

  /**
   * Edita un borrador (lo que viene reemplaza, `null` limpia, las listas se reemplazan enteras) y
   * responde como `GET /dtes/{id}`. `Idempotency-Key` es opcional: con ella, un reintento devuelve
   * la misma respuesta sin registrar otra edición.
   */
  @Patch(':id')
  @Alcance('dte:emitir')
  async editar(
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Headers('idempotency-key') clave: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const datos = validar(esquemaEdicion, cuerpo);
    if (clave === undefined) {
      await this.dtes.editar(id, datos);
      return this.dtes.detalle(id);
    }
    const { emisorId } = await this.dtes.obtener(id);
    const r = await this.idempotencia.ejecutar(
      { clave, operacion: 'editar_dte', emisorId, recurso: id, cuerpo },
      async () => {
        await this.dtes.editar(id, datos);
        return this.dtes.detalle(id);
      },
      200,
    );
    return responder(res, r);
  }

  /** Un borrador que no se emitirá: queda marcado y con su historial, no se borra. */
  @Post(':id/descartar')
  @Alcance('dte:emitir')
  @HttpCode(200)
  async descartar(@Param('id') id: string, @Body() cuerpo: unknown) {
    const { motivo } = validar(esquemaDescarte, cuerpo ?? {});
    await this.dtes.descartar(id, motivo);
    return this.dtes.detalle(id);
  }

  @Get(':id/eventos')
  @Alcance('dte:leer')
  eventos(@Param('id') id: string) {
    return this.dtes.eventos(id);
  }

  /** Exige `Idempotency-Key`, como `POST /dtes`. */
  @Post(':id/emitir')
  @Alcance('dte:emitir')
  async emitir(
    @Param('id') id: string,
    @Headers('idempotency-key') clave: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { emisorId } = await this.dtes.obtener(id);
    const r = await this.idempotencia.ejecutar(
      { clave, operacion: 'emitir_dte', emisorId, recurso: id },
      async () => this.dtes.detalle((await this.dtes.emitir(id)).id),
    );
    return responder(res, r);
  }

  @Post(':id/reenviar-sii')
  @Alcance('dte:emitir')
  @HttpCode(202)
  async reenviar(@Param('id') id: string) {
    await this.dtes.reenviar(id);
    return { encolado: true };
  }

  /** Encola el envío de XML (sobre del cliente) y PDF al receptor o a `{ para: [...] }`. */
  @Post(':id/enviar-correo')
  @Alcance('dte:emitir')
  @HttpCode(202)
  async enviarCorreo(@Param('id') id: string, @Body() cuerpo: unknown) {
    const datos = validar(esquemaCorreo, cuerpo ?? {});
    await this.dtes.encolarCorreo(id, datos.para);
    return { encolado: true };
  }

  /**
   * XML firmado. `?sobre=sii` o `?sobre=cliente` devuelven el EnvioDTE correspondiente.
   * Se entregan los bytes en ISO-8859-1, como declara el XML: si Express lo enviara como texto lo
   * recodificaría a UTF-8 y la firma dejaría de validar en cualquier texto con tildes o eñes.
   */
  @Get(':id/xml')
  @Alcance('dte:leer')
  async xml(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
    @Query('sobre') sobre?: string,
  ) {
    const dte = await this.dtes.obtener(id);
    const xml =
      sobre === 'sii' ? dte.xmlSobreSii : sobre === 'cliente' ? dte.xmlSobreCliente : dte.xmlDte;
    if (!xml) throw new NotFoundException('El documento todavía no está emitido');
    const sufijo = sobre === 'sii' || sobre === 'cliente' ? `-envio-${sobre}` : '';
    // Como descarga y sin ejecutar nada: el historial importado trae bytes de otro sistema, y un
    // XML abierto en el navegador podría traer XHTML o SVG con script en el origen de la API.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return new StreamableFile(Buffer.from(xml, 'latin1'), {
      type: 'application/xml; charset=ISO-8859-1',
      disposition: `attachment; filename="T${dte.tipoDte}F${dte.folio}${sufijo}.xml"`,
    });
  }
}
