import type { TipoDte } from '@emite-dte/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { claveIdempotencia, get, mensajeDeError, patch, post } from '../api';
import { Aviso, BuscadorEmpresa, Campo, Modal } from '../componentes';
import { TablaLineas, lineaDesdeProducto, lineasConIva } from '../emision/Lineas';
import { SeccionTransporte } from '../emision/Transporte';
import {
  avisoReferencia,
  calcular,
  cuerpoDte,
  cuerpoEdicion,
  documentoReferenciado,
  formDesdeDte,
  leerNumero,
  lineaVacia,
  nuevaClave,
  llevaTransporte,
  referenciaVacia,
  transporteVacio,
  type FormDte,
  type LineaForm,
} from '../emision/modelo';
import {
  INDICADORES_TRASLADO,
  TIPOS_DESPACHO,
  TIPOS_REFERENCIA,
  hoyChile,
  nombreTipo,
  numero,
  pesos,
  rut,
  sumarDias,
} from '../formato';
import { useEmisor, useSesion } from '../hooks';
import type { DteDetalle, DteListado, Empresa, EstimacionLineas, Pagina, Producto } from '../tipos';
import { FormEmpresa } from './Empresas';

const TIPOS_EMISION: TipoDte[] = [33, 34, 61, 56, 52];

const RAZON_REFERENCIA: Record<string, string> = {
  '1': 'Anula documento de referencia',
  '2': 'Corrige texto del documento de referencia',
  '3': 'Corrige montos',
};

/** «Ocupa 7 de 11 líneas en carta (plantilla «Clásica»)», con el aviso si no cabe. */
function textoEstimacion(e: EstimacionLineas): string {
  const plantilla = e.plantilla ? ` (plantilla «${e.plantilla.nombre}»)` : '';
  if (!e.capacidad) return `Ocupa ${e.ocupa} ${e.ocupa === 1 ? 'línea' : 'líneas'}${plantilla}.`;
  const admite = e.capacidad[e.papel];
  const base = `Ocupa ${e.ocupa} de ${admite} líneas en ${e.papel}${plantilla}.`;
  if (e.cabe !== false) return base;
  const otro = e.papel === 'carta' ? 'oficio' : 'carta';
  const alternativa =
    e.capacidad[otro] >= e.ocupa
      ? ` Cabría en ${otro} (${e.capacidad[otro]} líneas).`
      : ' Use una plantilla más compacta, acorte las descripciones o divida el documento.';
  return `${base} No cabe en una hoja y el SII exige una hoja por documento.${alternativa}`;
}

function formInicial(tipo: TipoDte): FormDte {
  return {
    tipoDte: tipo,
    fechaEmision: hoyChile(),
    formaPago: 1,
    fechaVencimiento: '',
    receptorRut: '',
    direccionId: '',
    contacto: '',
    lineas: [lineaVacia()],
    referencias: [],
    descuentoGlobalPct: '',
    preciosConIva: false,
    indTraslado: '',
    tipoDespacho: '',
    amparaTraslado: false,
    transporte: transporteVacio(hoyChile()),
    observaciones: '',
  };
}

export function Emitir() {
  const { emisor } = useEmisor();
  const creaClientes = useSesion().puede('catalogo:escribir');
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const tipoInicial = Number(params.get('tipo') ?? 33) as TipoDte;
  const [form, setForm] = useState<FormDte>(() => formInicial(tipoInicial));
  const [cliente, setCliente] = useState<Empresa | null>(null);
  const [nuevoCliente, setNuevoCliente] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const intento = useRef<{ cuerpo: string; clave: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const calculo = useMemo(() => calcular(form), [form]);
  const t = calculo.resultado.totales;

  // «Ocupa N de M líneas»: la misma cuenta con que la API rechaza lo que no cabe en una hoja,
  // consultada un momento después de dejar de escribir.
  const [estimacion, setEstimacion] = useState<EstimacionLineas | null>(null);
  useEffect(() => {
    const items = form.lineas
      .filter((l) => l.nombre.trim())
      .map((l) => ({
        nombre: l.nombre.trim(),
        descripcion: l.descripcion.trim() || undefined,
        descuento: leerNumero(l.descuentoPct) > 0,
      }));
    if (items.length === 0) {
      setEstimacion(null);
      return;
    }
    let vigente = true;
    const temporizador = setTimeout(() => {
      post<EstimacionLineas>(`/emisores/${emisor.id}/plantillas/estimacion`, {
        tipoDte: form.tipoDte,
        items,
        referencias: form.referencias.filter((r) => r.folio.trim() || r.tipoDocumento.trim())
          .length,
        descuentoGlobal: leerNumero(form.descuentoGlobalPct) > 0,
      })
        .then((e) => vigente && setEstimacion(e))
        .catch(() => vigente && setEstimacion(null));
    }, 400);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [emisor.id, form.tipoDte, form.lineas, form.referencias, form.descuentoGlobalPct]);

  // Nota contra un documento propio que el SII no aceptó: el SII la rechazaría. Se mira el estado
  // de cada documento referenciado y se avisa bajo la referencia y al confirmar; no impide emitir.
  const referenciados = form.referencias
    .map((r) => documentoReferenciado(form.tipoDte, r))
    .filter((d) => d !== null)
    .map((d) => `${d.tipo}:${d.folio}`)
    .join(',');
  const [avisosRef, setAvisosRef] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!referenciados) {
      setAvisosRef({});
      return;
    }
    let vigente = true;
    const temporizador = setTimeout(() => {
      void Promise.all(
        [...new Set(referenciados.split(','))].map(async (clave) => {
          const [tipo, folio] = clave.split(':');
          const pagina = await get<Pagina<DteListado>>(
            `/dtes?emisorId=${emisor.id}&tipo=${tipo}&folio=${folio}&limit=1`,
          );
          const doc = pagina.data[0];
          return [clave, doc ? avisoReferencia(doc) : null] as const;
        }),
      )
        .then((pares) => {
          if (!vigente) return;
          setAvisosRef(
            Object.fromEntries(pares.filter((p): p is [string, string] => p[1] !== null)),
          );
        })
        .catch(() => vigente && setAvisosRef({}));
    }, 400);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [emisor.id, referenciados]);
  const avisoDeReferencia = (r: FormDte['referencias'][number]) => {
    const d = documentoReferenciado(form.tipoDte, r);
    return d ? (avisosRef[`${d.tipo}:${d.folio}`] ?? null) : null;
  };
  const avisosNota = [...new Set(form.referencias.map(avisoDeReferencia).filter((a) => a))];

  const cambiar = (parcial: Partial<FormDte>) => setForm((f) => ({ ...f, ...parcial }));
  const cambiarLinea = (clave: string, parcial: Partial<LineaForm>) =>
    setForm((f) => ({
      ...f,
      lineas: f.lineas.map((l) => (l.clave === clave ? { ...l, ...parcial } : l)),
    }));

  const elegirCliente = (e: Empresa) => {
    setCliente(e);
    const credito = e.condicionPago === 'credito';
    setForm((f) => ({
      ...f,
      receptorRut: e.rut ?? '',
      direccionId: e.direcciones.find((d) => d.esPrincipal)?.id ?? e.direcciones[0]?.id ?? '',
      contacto: '',
      formaPago: credito ? 2 : 1,
      fechaVencimiento:
        credito && e.diasCredito > 0 ? sumarDias(f.fechaEmision, e.diasCredito) : '',
    }));
  };

  // Editar un borrador guardado: ?editar=<id>. Se usa la misma emisión guiada; guardar hace PATCH.
  const editarId = params.get('editar');
  const [cargandoBorrador, setCargandoBorrador] = useState(!!editarId);
  // Una clave por visita para emitir el borrador editado: un doble clic no emite dos veces.
  const claveEmitir = useRef(claveIdempotencia());
  useEffect(() => {
    if (!editarId) return;
    void (async () => {
      try {
        const d = await get<DteDetalle>(`/dtes/${editarId}`);
        if (d.estado !== 'borrador') {
          setError(`El documento está ${d.estado}: sólo un borrador se edita.`);
          return;
        }
        const empresa = await get<Empresa>(
          `/empresas/por-rut/${encodeURIComponent(d.receptorSnapshot.rut)}?emisorId=${emisor.id}`,
        ).catch(() => null);
        if (empresa) setCliente(empresa);
        else setAviso(`El receptor ${rut(d.receptorSnapshot.rut)} ya no está en el catálogo.`);
        setForm(formDesdeDte(d, empresa));
      } catch (e) {
        setError(mensajeDeError(e));
      } finally {
        setCargandoBorrador(false);
      }
    })();
  }, [editarId]);

  // Nota de crédito o débito desde un documento: ?ref=<id>&codigo=1|2|3&tipo=61|56
  const refId = params.get('ref');
  useEffect(() => {
    if (!refId) return;
    const codigo = (params.get('codigo') ?? '1') as '1' | '2' | '3';
    void (async () => {
      try {
        const ref = await get<DteDetalle>(`/dtes/${refId}`);
        const empresa = await get<Empresa>(
          `/empresas/por-rut/${encodeURIComponent(ref.receptorSnapshot.rut)}?emisorId=${emisor.id}`,
        ).catch(() => null);
        if (empresa) elegirCliente(empresa);
        else
          setAviso(
            `El receptor ${rut(ref.receptorSnapshot.rut)} no está en el catálogo: créelo para emitir la nota.`,
          );
        setForm((f) => ({
          ...f,
          tipoDte: tipoInicial,
          lineas:
            codigo === '2'
              ? [{ ...lineaVacia(), nombre: 'Corrige texto', descripcion: '', precio: '0' }]
              : ref.items.map((i) => ({
                  clave: nuevaClave(),
                  productoId: i.productoId ?? undefined,
                  codigo: i.codigo ?? '',
                  nombre: i.nombre,
                  descripcion: i.descripcion ?? '',
                  cantidad: String(i.cantidad),
                  unidad: i.unidad ?? '',
                  precio: String(i.precioUnitario),
                  descuentoPct: i.descuentoPct ? String(i.descuentoPct) : '',
                  exento: i.exento,
                })),
          descuentoGlobalPct: ref.descuentoGlobalPct ? String(ref.descuentoGlobalPct) : '',
          referencias: [
            {
              clave: nuevaClave(),
              tipoDocumento: String(ref.tipoDte),
              folio: String(ref.folio ?? ''),
              fecha: ref.fechaEmision.slice(0, 10),
              codigo,
              razon: RAZON_REFERENCIA[codigo] ?? '',
            },
          ],
        }));
      } catch (e) {
        setError(mensajeDeError(e));
      }
    })();
  }, [refId]);

  const agregarProducto = (p: Producto) =>
    setForm((f) => ({
      ...f,
      lineas: [
        ...f.lineas.filter((l) => l.nombre || l.precio || l.codigo),
        lineaDesdeProducto(p, f.preciosConIva),
      ],
    }));

  const alternarIva = (conIva: boolean) =>
    setForm((f) => ({ ...f, preciosConIva: conIva, lineas: lineasConIva(f.lineas, conIva) }));

  const enviar = async (emitir: boolean) => {
    setEnviando(true);
    setError(null);
    try {
      if (editarId) {
        const cuerpo = cuerpoEdicion(form);
        const texto = JSON.stringify(cuerpo);
        if (intento.current?.cuerpo !== texto) {
          intento.current = { cuerpo: texto, clave: claveIdempotencia() };
        }
        await patch(`/dtes/${editarId}`, cuerpo, { 'idempotency-key': intento.current.clave });
        if (emitir) {
          await post(`/dtes/${editarId}/emitir`, {}, { 'idempotency-key': claveEmitir.current });
        }
        navegar(`/documentos/${editarId}`);
        return;
      }
      // Reintentar el mismo documento (p. ej. tras un corte de red) repite la clave: la API
      // devuelve el documento ya creado en vez de crear otro. Cambiar algo es otro documento.
      const cuerpo = cuerpoDte(form, emisor.id, emitir);
      const texto = JSON.stringify(cuerpo);
      if (intento.current?.cuerpo !== texto) {
        intento.current = { cuerpo: texto, clave: claveIdempotencia() };
      }
      const creado = await post<{ id: string }>('/dtes', cuerpo, {
        'idempotency-key': intento.current.clave,
      });
      navegar(`/documentos/${creado.id}`);
    } catch (e) {
      setError(mensajeDeError(e));
      setConfirmar(false);
    } finally {
      setEnviando(false);
    }
  };

  const esNota = form.tipoDte === 61 || form.tipoDte === 56;
  const esGuia = form.tipoDte === 52;
  const direccionCliente =
    cliente?.direcciones.find((d) => d.id === form.direccionId) ??
    cliente?.direcciones.find((d) => d.esPrincipal);
  const destinoCliente = direccionCliente
    ? `${direccionCliente.direccion}, ${direccionCliente.comuna}`
    : undefined;
  const exentoForzado = form.tipoDte === 34;

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>{editarId ? 'Editar borrador' : 'Emitir documento'}</h1>
        <div className="segmentos" role="radiogroup" aria-label="Tipo de documento">
          {TIPOS_EMISION.map((tipo) => (
            <button
              key={tipo}
              role="radio"
              aria-checked={form.tipoDte === tipo}
              className={form.tipoDte === tipo ? 'activo' : undefined}
              onClick={() => cambiar({ tipoDte: tipo })}
            >
              {nombreTipo(tipo).replace(' electrónica', '')}
            </button>
          ))}
        </div>
      </div>
      <Aviso tipo="alerta">{aviso}</Aviso>
      {editarId && cargandoBorrador && <Aviso tipo="info">Cargando el borrador…</Aviso>}

      <section className="tarjeta">
        <h2>1 · Cliente</h2>
        {cargandoBorrador ? null : !cliente ? (
          <div className="fila">
            <div className="crece">
              <BuscadorEmpresa alElegir={elegirCliente} autoFocus />
            </div>
            {creaClientes && <button onClick={() => setNuevoCliente(true)}>Nuevo cliente</button>}
          </div>
        ) : (
          <div className="cliente-elegido">
            <div>
              <strong>{cliente.razonSocial}</strong> · {rut(cliente.rut)}
              <div className="tenue">
                {cliente.giro ?? 'Sin giro'} ·{' '}
                {cliente.correosDte
                  .filter((c) => c.activo)
                  .map((c) => c.email)
                  .join(', ') || 'sin correo DTE'}{' '}
                ·{' '}
                {cliente.condicionPago === 'credito'
                  ? `crédito ${cliente.diasCredito} días`
                  : 'contado'}
              </div>
              {!esGuia && (!cliente.giro || cliente.direcciones.length === 0) && (
                <Aviso tipo="alerta">
                  A este cliente le falta giro o dirección: el documento será rechazado. Complete la
                  ficha en Clientes.
                </Aviso>
              )}
            </div>
            <div className="fila">
              {cliente.direcciones.length > 0 && (
                <Campo etiqueta="Dirección">
                  <select
                    value={form.direccionId}
                    onChange={(e) => cambiar({ direccionId: e.target.value })}
                  >
                    {cliente.direcciones.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.direccion}, {d.comuna}
                        {d.esPrincipal ? ' (principal)' : ''}
                      </option>
                    ))}
                  </select>
                </Campo>
              )}
              {cliente.contactos.length > 0 && (
                <Campo etiqueta="Contacto">
                  <select
                    value={form.contacto}
                    onChange={(e) => cambiar({ contacto: e.target.value })}
                  >
                    <option value="">{cliente.contactos[0]?.nombre} (predeterminado)</option>
                    {cliente.contactos.slice(1).map((c) => (
                      <option key={c.id} value={c.nombre}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
              )}
              <button
                className="enlace"
                onClick={() => {
                  setCliente(null);
                  cambiar({ receptorRut: '', direccionId: '' });
                }}
              >
                Cambiar
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="tarjeta">
        <h2>2 · Datos del documento</h2>
        <div className="fila">
          <Campo etiqueta="Fecha de emisión" ancho="corto">
            <input
              type="date"
              value={form.fechaEmision}
              max={hoyChile()}
              onChange={(e) => cambiar({ fechaEmision: e.target.value })}
            />
          </Campo>
          {!esGuia && (
            <Campo etiqueta="Forma de pago" ancho="corto">
              <select
                value={form.formaPago}
                onChange={(e) => cambiar({ formaPago: Number(e.target.value) as 1 | 2 | 3 })}
              >
                <option value={1}>Contado</option>
                <option value={2}>Crédito</option>
                <option value={3}>Sin costo</option>
              </select>
            </Campo>
          )}
          {!esGuia && form.formaPago === 2 && (
            <Campo etiqueta="Vencimiento" ancho="corto">
              <input
                type="date"
                value={form.fechaVencimiento}
                min={form.fechaEmision}
                onChange={(e) => cambiar({ fechaVencimiento: e.target.value })}
              />
            </Campo>
          )}
          {esGuia && (
            <>
              <Campo etiqueta="Tipo de traslado">
                <select
                  value={form.indTraslado}
                  onChange={(e) => cambiar({ indTraslado: e.target.value })}
                >
                  <option value="">Elegir…</option>
                  {Object.entries(INDICADORES_TRASLADO).map(([k, v]) => (
                    <option key={k} value={k}>
                      {k} · {v}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Despacho">
                <select
                  value={form.tipoDespacho}
                  onChange={(e) => cambiar({ tipoDespacho: e.target.value })}
                >
                  <option value="">No informar</option>
                  {Object.entries(TIPOS_DESPACHO).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Campo>
            </>
          )}
        </div>
        {(form.tipoDte === 33 || form.tipoDte === 34) && (
          <label className="interruptor">
            <input
              type="checkbox"
              checked={form.amparaTraslado}
              onChange={(e) => cambiar({ amparaTraslado: e.target.checked })}
            />{' '}
            Esta factura ampara el traslado de los bienes (sin guía de despacho)
          </label>
        )}
        {llevaTransporte(form) && (
          <SeccionTransporte
            valor={form.transporte}
            onChange={(t) => setForm((f) => ({ ...f, transporte: { ...f.transporte, ...t } }))}
            rutEmisor={emisor?.rut}
            destinoCliente={destinoCliente}
          />
        )}
      </section>

      <section className="tarjeta">
        <div className="titulo">
          <h2>3 · Detalle</h2>
          <label className="interruptor">
            <input
              type="checkbox"
              checked={form.preciosConIva}
              disabled={exentoForzado}
              onChange={(e) => alternarIva(e.target.checked)}
            />
            Escribir precios con IVA incluido
          </label>
        </div>
        <TablaLineas
          lineas={form.lineas}
          montos={calculo.resultado.lineas.map((l) => l.monto)}
          preciosConIva={form.preciosConIva}
          exentoForzado={exentoForzado}
          cambiarLinea={cambiarLinea}
          quitar={(clave) =>
            setForm((f) => ({ ...f, lineas: f.lineas.filter((x) => x.clave !== clave) }))
          }
          agregar={() => setForm((f) => ({ ...f, lineas: [...f.lineas, lineaVacia()] }))}
          agregarProducto={agregarProducto}
          extra={
            <Campo etiqueta="Descuento global %" ancho="corto" ayuda="Sólo sobre lo afecto">
              <input
                className="num"
                inputMode="decimal"
                value={form.descuentoGlobalPct}
                onChange={(e) => cambiar({ descuentoGlobalPct: e.target.value })}
              />
            </Campo>
          }
        />
      </section>

      <section className="tarjeta">
        <div className="titulo">
          <h2>4 · Referencias {esNota ? '(obligatoria)' : '(opcional)'}</h2>
          <button
            onClick={() =>
              setForm((f) => ({
                ...f,
                referencias: [...f.referencias, referenciaVacia(f.fechaEmision)],
              }))
            }
          >
            + Referencia
          </button>
        </div>
        {form.referencias.length === 0 && (
          <p className="tenue">
            Orden de compra, HES, cotización o, en notas de crédito y débito, el documento que se
            modifica.
          </p>
        )}
        {form.referencias.map((r) => {
          const cambiarRef = (parcial: Partial<typeof r>) =>
            setForm((f) => ({
              ...f,
              referencias: f.referencias.map((x) =>
                x.clave === r.clave ? { ...x, ...parcial } : x,
              ),
            }));
          return (
            <div className="pila" key={r.clave}>
              <div className="fila">
                <Campo etiqueta="Tipo">
                  <input
                    list="tipos-referencia"
                    value={r.tipoDocumento}
                    maxLength={3}
                    placeholder="801, HES…"
                    onChange={(e) => cambiarRef({ tipoDocumento: e.target.value.toUpperCase() })}
                  />
                </Campo>
                <Campo etiqueta="Folio" ancho="corto">
                  <input
                    value={r.folio}
                    maxLength={18}
                    onChange={(e) => cambiarRef({ folio: e.target.value })}
                  />
                </Campo>
                <Campo etiqueta="Fecha" ancho="corto">
                  <input
                    type="date"
                    value={r.fecha}
                    onChange={(e) => cambiarRef({ fecha: e.target.value })}
                  />
                </Campo>
                {esNota && (
                  <Campo etiqueta="Código">
                    <select
                      value={r.codigo}
                      onChange={(e) => {
                        const codigo = e.target.value as typeof r.codigo;
                        cambiarRef({ codigo, razon: RAZON_REFERENCIA[codigo] ?? r.razon });
                      }}
                    >
                      <option value="">—</option>
                      <option value="1">1 · Anula</option>
                      <option value="2">2 · Corrige texto</option>
                      <option value="3">3 · Corrige montos</option>
                    </select>
                  </Campo>
                )}
                <Campo etiqueta="Razón">
                  <input
                    value={r.razon}
                    maxLength={90}
                    onChange={(e) => cambiarRef({ razon: e.target.value })}
                  />
                </Campo>
                <button
                  className="boton-icono"
                  aria-label="Quitar referencia"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      referencias: f.referencias.filter((x) => x.clave !== r.clave),
                    }))
                  }
                >
                  ×
                </button>
              </div>
              <Aviso tipo="alerta">{avisoDeReferencia(r)}</Aviso>
            </div>
          );
        })}
        <datalist id="tipos-referencia">
          {TIPOS_REFERENCIA.map((t) => (
            <option key={t.codigo} value={t.codigo}>
              {t.nombre}
            </option>
          ))}
        </datalist>
        <Campo etiqueta="Observaciones internas" ayuda="No van al SII ni al PDF">
          <textarea
            rows={2}
            value={form.observaciones}
            maxLength={2000}
            onChange={(e) => cambiar({ observaciones: e.target.value })}
          />
        </Campo>
      </section>

      <section className="tarjeta totales-emision">
        <dl className="totales">
          {t.neto > 0 && (
            <>
              <dt>Neto</dt>
              <dd>{pesos(t.neto)}</dd>
            </>
          )}
          {calculo.resultado.descuentoGlobalMonto > 0 && (
            <>
              <dt>Descuento global</dt>
              <dd>−{pesos(calculo.resultado.descuentoGlobalMonto)}</dd>
            </>
          )}
          {t.exento > 0 && (
            <>
              <dt>Exento</dt>
              <dd>{pesos(t.exento)}</dd>
            </>
          )}
          {t.neto > 0 && (
            <>
              <dt>IVA 19 %</dt>
              <dd>{pesos(t.iva)}</dd>
            </>
          )}
          <dt className="total">Total</dt>
          <dd className="total">{pesos(t.total)}</dd>
        </dl>
        <div className="pila">
          {estimacion && (
            <p className={`lineas-hoja${estimacion.cabe === false ? ' excede' : ''}`}>
              {textoEstimacion(estimacion)}
            </p>
          )}
          {calculo.errores.length > 0 && (
            <ul className="faltantes">
              {calculo.errores.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <Aviso>{error}</Aviso>
          <div className="acciones">
            <button
              disabled={enviando || cargandoBorrador || !form.receptorRut}
              onClick={() => void enviar(false)}
            >
              {editarId ? 'Guardar cambios' : 'Guardar borrador'}
            </button>
            <button
              className="primario"
              disabled={
                enviando ||
                cargandoBorrador ||
                calculo.errores.length > 0 ||
                estimacion?.cabe === false
              }
              title={
                estimacion?.cabe === false
                  ? 'No cabe en una hoja con esta plantilla: la API lo rechazaría. El borrador sí se puede guardar.'
                  : undefined
              }
              onClick={() => setConfirmar(true)}
            >
              Emitir {nombreTipo(form.tipoDte).replace(' electrónica', '').toLowerCase()}
            </button>
          </div>
        </div>
      </section>

      {nuevoCliente && (
        <Modal titulo="Nuevo cliente" alCerrar={() => setNuevoCliente(false)} ancho={860}>
          <FormEmpresa
            alGuardar={(e) => {
              setNuevoCliente(false);
              elegirCliente(e);
            }}
          />
        </Modal>
      )}

      {confirmar && cliente && (
        <Modal titulo="Confirmar emisión" alCerrar={() => setConfirmar(false)} ancho={520}>
          <div className="pila">
            <p>
              Se emitirá una <strong>{nombreTipo(form.tipoDte).toLowerCase()}</strong> a{' '}
              <strong>{cliente.razonSocial}</strong> ({rut(cliente.rut)}) por{' '}
              <strong>{pesos(t.total)}</strong>, {form.lineas.length}{' '}
              {form.lineas.length === 1 ? 'línea' : 'líneas'}, con{' '}
              {numero(form.lineas.reduce((a, l) => a + (leerNumero(l.cantidad) || 0), 0))} unidades.
            </p>
            <p className="tenue">
              Se asigna el folio, se timbra y se firma, y se envía al SII
              {emisor.ambiente === 'certificacion' ? ' de certificación (Maullin)' : ''}. Un
              documento emitido no se puede modificar: se corrige con una nota de crédito o débito.
            </p>
            {avisosNota.map((a) => (
              <Aviso tipo="alerta" key={a}>
                {a}
              </Aviso>
            ))}
            <div className="acciones">
              <button onClick={() => setConfirmar(false)}>Volver</button>
              <button className="primario" disabled={enviando} onClick={() => void enviar(true)}>
                {enviando ? 'Emitiendo…' : 'Emitir ahora'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
