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
  formDuplicado,
  leerNumero,
  lineasDesdeItems,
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
  fecha,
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

/** Estados de un documento que vale la pena repetir: emitido y no rechazado ni anulado. */
const ESTADOS_REPETIBLES: string[] = [
  'emitido',
  'enviado_sii',
  'aceptado',
  'aceptado_reparos',
  'importado',
];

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
  const creaClientes = useSesion().tiene('ventas:crear');
  // Emitir al SII es «ventas:sensible»; sin él sólo se guarda el borrador (la API lo rechaza).
  const emiteSii = useSesion().tiene('ventas:sensible');
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const tipoInicial = Number(params.get('tipo') ?? 33) as TipoDte;
  const [form, setForm] = useState<FormDte>(() => formInicial(tipoInicial));
  const [cliente, setCliente] = useState<Empresa | null>(null);
  const [nuevoCliente, setNuevoCliente] = useState(false);
  // Lo escrito en el buscador de clientes: «Nuevo cliente» parte con ese RUT o razón social.
  const [textoCliente, setTextoCliente] = useState('');
  // Último documento del mismo tipo al cliente elegido, para repetirlo en un clic.
  const [ultimo, setUltimo] = useState<DteListado | null>(null);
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

  const duplicarId = params.get('duplicar');
  const refId = params.get('ref');
  const editarIdParam = params.get('editar');
  useEffect(() => {
    setUltimo(null);
    if (!cliente || editarIdParam || refId || duplicarId) return;
    let vigente = true;
    get<Pagina<DteListado>>(
      `/dtes?emisorId=${emisor.id}&receptor_id=${cliente.id}&tipo=${form.tipoDte}&limit=10`,
    )
      .then((p) => {
        const valido = p.data.find((d) => ESTADOS_REPETIBLES.includes(d.estado));
        if (vigente) setUltimo(valido ?? null);
      })
      .catch(() => vigente && setUltimo(null));
    return () => {
      vigente = false;
    };
  }, [cliente?.id, form.tipoDte]);

  const repetirUltimo = async () => {
    if (!ultimo) return;
    try {
      const d = await get<DteDetalle>(`/dtes/${ultimo.id}`);
      setForm((f) => ({
        ...f,
        lineas: lineasDesdeItems(d.items),
        descuentoGlobalPct: d.descuentoGlobalPct ? String(d.descuentoGlobalPct) : '',
        preciosConIva: false,
      }));
      setUltimo(null);
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  // Guías del cliente que ninguna factura cita: se pueden juntar en esta factura.
  const [guiasPendientes, setGuiasPendientes] = useState<DteListado[]>([]);
  const [eligiendoGuias, setEligiendoGuias] = useState(false);
  const facturable = form.tipoDte === 33 || form.tipoDte === 34;
  useEffect(() => {
    setGuiasPendientes([]);
    if (!cliente || !facturable) return;
    let vigente = true;
    get<DteListado[]>(`/dtes/guias-por-facturar?emisorId=${emisor.id}&receptor_id=${cliente.id}`)
      .then((g) => vigente && setGuiasPendientes(g))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [cliente?.id, facturable]);
  const guiasCitadas = new Set(
    form.referencias.filter((r) => r.tipoDocumento === '52').map((r) => r.folio.trim()),
  );
  const guiasPorAgregar = guiasPendientes.filter((g) => !guiasCitadas.has(String(g.folio)));

  /** Suma a la factura las líneas de las guías y una referencia a cada una. */
  const agregarGuias = async (ids: string[]) => {
    try {
      const guias = await Promise.all(ids.map((id) => get<DteDetalle>(`/dtes/${id}`)));
      setForm((f) => ({
        ...f,
        tipoDte: f.tipoDte === 34 ? 34 : 33,
        lineas: [
          ...f.lineas.filter((l) => l.nombre.trim() || l.precio.trim() || l.codigo.trim()),
          ...guias.flatMap((g) => lineasDesdeItems(g.items)),
        ],
        referencias: [
          ...f.referencias,
          ...guias
            .filter(
              (g) =>
                !f.referencias.some((r) => r.tipoDocumento === '52' && r.folio === String(g.folio)),
            )
            .map((g) => ({
              clave: nuevaClave(),
              tipoDocumento: '52',
              folio: String(g.folio ?? ''),
              fecha: g.fechaEmision.slice(0, 10),
              codigo: '' as const,
              razon: '',
            })),
        ],
      }));
      setEligiendoGuias(false);
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  // Facturar guías desde su detalle: ?guias=<id>,<id>. El cliente es el de la primera.
  const guiasParam = params.get('guias');
  useEffect(() => {
    if (!guiasParam || editarId) return;
    const ids = guiasParam.split(',').filter(Boolean).slice(0, 30);
    void (async () => {
      try {
        const primera = await get<DteDetalle>(`/dtes/${ids[0]}`);
        const empresa = await get<Empresa>(
          `/empresas/por-rut/${encodeURIComponent(primera.receptorSnapshot.rut)}?emisorId=${emisor.id}`,
        ).catch(() => null);
        if (empresa) elegirCliente(empresa);
        else setAviso(`El receptor ${rut(primera.receptorSnapshot.rut)} no está en el catálogo.`);
        await agregarGuias(ids);
      } catch (e) {
        setError(mensajeDeError(e));
      }
    })();
  }, [guiasParam]);

  // Duplicar un documento: ?duplicar=<id>. Mismas líneas y cliente, fecha de hoy.
  useEffect(() => {
    if (!duplicarId) return;
    void (async () => {
      try {
        const d = await get<DteDetalle>(`/dtes/${duplicarId}`);
        const empresa = await get<Empresa>(
          `/empresas/por-rut/${encodeURIComponent(d.receptorSnapshot.rut)}?emisorId=${emisor.id}`,
        ).catch(() => null);
        if (empresa) setCliente(empresa);
        else setAviso(`El receptor ${rut(d.receptorSnapshot.rut)} ya no está en el catálogo.`);
        const copia = formDuplicado(d, empresa, hoyChile());
        const tipoValido = TIPOS_EMISION.includes(copia.tipoDte);
        setForm({ ...copia, tipoDte: tipoValido ? copia.tipoDte : 33 });
        if (!tipoValido)
          setAviso(`Copia de ${nombreTipo(d.tipoDte)}: aquí se emite como factura electrónica.`);
      } catch (e) {
        setError(mensajeDeError(e));
      }
    })();
  }, [duplicarId]);

  // Editar un borrador guardado: ?editar=<id>. Se usa la misma emisión guiada; guardar hace PATCH.
  const editarId = editarIdParam;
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

  // Facturar a un cliente desde Inicio o su ficha: ?receptor=<empresaId>.
  const receptorId = params.get('receptor');
  useEffect(() => {
    if (!receptorId || editarId) return;
    get<Empresa>(`/empresas/${receptorId}`)
      .then(elegirCliente)
      .catch((e) => setAviso(mensajeDeError(e)));
  }, [receptorId]);

  // Nota de crédito o débito desde un documento: ?ref=<id>&codigo=1|2|3&tipo=61|56
  useEffect(() => {
    if (!refId) return;
    const codigo = (params.get('codigo') ?? '1') as '1' | '2' | '3';
    const devolucion = params.get('devolucion') === '1' && tipoInicial === 61;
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
              : lineasDesdeItems(ref.items),
          descuentoGlobalPct: ref.descuentoGlobalPct ? String(ref.descuentoGlobalPct) : '',
          devolucionStock: devolucion,
          referencias: [
            {
              clave: nuevaClave(),
              tipoDocumento: String(ref.tipoDte),
              folio: String(ref.folio ?? ''),
              fecha: ref.fechaEmision.slice(0, 10),
              codigo,
              razon: devolucion ? 'Devolución de mercaderías' : (RAZON_REFERENCIA[codigo] ?? ''),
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

  const puedeEmitir =
    !enviando && !cargandoBorrador && calculo.errores.length === 0 && estimacion?.cabe !== false;
  // Ctrl+Enter (⌘+Enter en Mac) abre la confirmación; ahí Enter emite.
  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || confirmar || !cliente) return;
      e.preventDefault();
      if (puedeEmitir && emiteSii) setConfirmar(true);
    };
    window.addEventListener('keydown', alPresionar);
    return () => window.removeEventListener('keydown', alPresionar);
  }, [puedeEmitir, confirmar, cliente]);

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
              <BuscadorEmpresa
                alElegir={elegirCliente}
                autoFocus
                alCambiarTexto={setTextoCliente}
              />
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
              {facturable && guiasPorAgregar.length > 0 && (
                <button className="enlace" onClick={() => setEligiendoGuias(true)}>
                  {guiasPorAgregar.length === 1
                    ? '1 guía de despacho sin facturar: agregarla a esta factura…'
                    : `${guiasPorAgregar.length} guías de despacho sin facturar: agregarlas a esta factura…`}
                </button>
              )}
              {ultimo && form.lineas.every((l) => !l.nombre.trim() && !l.precio.trim()) && (
                <button className="enlace" onClick={() => void repetirUltimo()}>
                  Repetir la última{' '}
                  {nombreTipo(ultimo.tipoDte).replace(' electrónica', '').toLowerCase()} (N°{' '}
                  {ultimo.folio}, {fecha(ultimo.fechaEmision)}, {pesos(ultimo.montoTotal)})
                </button>
              )}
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
        {form.tipoDte === 61 && (
          <label className="interruptor">
            <input
              type="checkbox"
              checked={!!form.devolucionStock}
              onChange={(e) => cambiar({ devolucionStock: e.target.checked })}
            />
            Es por devolución: al emitirla, lo devuelto de productos que llevan inventario vuelve al
            stock
          </label>
        )}
        {form.tipoDte === 61 && form.devolucionStock && (
          <p className="tenue">
            Deje sólo las líneas y cantidades devueltas. Vuelven al stock al costo con que salieron,
            sin pasar de lo vendido en el documento citado. Una nota que anula (código 1) ya
            devuelve todo y no necesita esta marca.
          </p>
        )}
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
            {emiteSii && (
              <button
                className="primario"
                disabled={!puedeEmitir}
                title={
                  estimacion?.cabe === false
                    ? 'No cabe en una hoja con esta plantilla: la API lo rechazaría. El borrador sí se puede guardar.'
                    : 'Atajo: Ctrl+Enter'
                }
                onClick={() => setConfirmar(true)}
              >
                Emitir {nombreTipo(form.tipoDte).replace(' electrónica', '').toLowerCase()}
              </button>
            )}
          </div>
        </div>
      </section>

      {eligiendoGuias && (
        <Modal
          titulo="Facturar guías de despacho"
          alCerrar={() => setEligiendoGuias(false)}
          ancho={640}
        >
          <ElegirGuias guias={guiasPorAgregar} alAgregar={(ids) => void agregarGuias(ids)} />
        </Modal>
      )}
      {nuevoCliente && (
        <Modal titulo="Nuevo cliente" alCerrar={() => setNuevoCliente(false)} ancho={860}>
          <FormEmpresa
            inicial={textoCliente}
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
              <button
                className="primario"
                autoFocus
                disabled={enviando}
                onClick={() => void enviar(true)}
              >
                {enviando ? 'Emitiendo…' : 'Emitir ahora'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Elige qué guías pendientes del cliente van a la factura; todas marcadas al abrir. */
function ElegirGuias({
  guias,
  alAgregar,
}: {
  guias: DteListado[];
  alAgregar: (ids: string[]) => void;
}) {
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(guias.map((g) => g.id)));
  const alternar = (id: string) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const total = guias.filter((g) => marcadas.has(g.id)).reduce((a, g) => a + g.montoTotal, 0);
  return (
    <div className="pila">
      <p className="tenue">
        Sus líneas se suman al detalle y cada guía queda citada como referencia. La factura no
        vuelve a sacar del inventario lo que la guía ya sacó.
      </p>
      <table>
        <thead>
          <tr>
            <th />
            <th>Guía</th>
            <th>Fecha</th>
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {guias.map((g) => (
            <tr key={g.id} className="clicable" onClick={() => alternar(g.id)}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Guía ${g.folio}`}
                  checked={marcadas.has(g.id)}
                  onChange={() => alternar(g.id)}
                  onClick={(e) => e.stopPropagation()}
                />
              </td>
              <td>N° {g.folio}</td>
              <td>{fecha(g.fechaEmision)}</td>
              <td className="num">{pesos(g.montoTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="acciones">
        <span className="tenue">Suman {pesos(total)}</span>
        <button
          className="primario"
          disabled={marcadas.size === 0}
          onClick={() => alAgregar(guias.filter((g) => marcadas.has(g.id)).map((g) => g.id))}
        >
          Agregar {marcadas.size} {marcadas.size === 1 ? 'guía' : 'guías'}
        </button>
      </div>
    </div>
  );
}
