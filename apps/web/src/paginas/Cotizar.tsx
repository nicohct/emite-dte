import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get, mensajeDeError, patch, post } from '../api';
import { Aviso, BuscadorEmpresa, Campo, Modal } from '../componentes';
import { TablaLineas, lineaDesdeProducto, lineasConIva } from '../emision/Lineas';
import {
  calcular,
  cuerpoDte,
  lineaVacia,
  nuevaClave,
  transporteVacio,
  type FormDte,
  type LineaForm,
} from '../emision/modelo';
import { hoyChile, pesos, rut, sumarDias } from '../formato';
import { useEmisor, useSesion } from '../hooks';
import type { Cotizacion, Empresa, Emisor } from '../tipos';
import { FormEmpresa } from './Empresas';

interface FormCotizacion {
  fechaEmision: string;
  vigenteHasta: string;
  formaPago: 1 | 2 | 3;
  receptorRut: string;
  direccionId: string;
  contacto: string;
  lineas: LineaForm[];
  descuentoGlobalPct: string;
  preciosConIva: boolean;
  condiciones: string;
  observaciones: string;
  ocNumero: string;
  ocFecha: string;
}

/** Cotización en blanco con la vigencia y las condiciones por omisión de los datos del emisor. */
function formInicial(emisor?: Pick<Emisor, 'condicionesCotizacion' | 'vigenciaCotizacionDias'>) {
  const hoy = hoyChile();
  const form: FormCotizacion = {
    fechaEmision: hoy,
    vigenteHasta: sumarDias(hoy, emisor?.vigenciaCotizacionDias ?? 30),
    formaPago: 1,
    receptorRut: '',
    direccionId: '',
    contacto: '',
    lineas: [lineaVacia()],
    descuentoGlobalPct: '',
    preciosConIva: false,
    condiciones: emisor?.condicionesCotizacion ?? '',
    observaciones: '',
    ocNumero: '',
    ocFecha: '',
  };
  return form;
}

function formDesdeCotizacion(c: Cotizacion, cliente: Empresa | null): FormCotizacion {
  return {
    fechaEmision: c.fechaEmision.slice(0, 10),
    vigenteHasta: c.vigenteHasta ? c.vigenteHasta.slice(0, 10) : '',
    formaPago: (c.formaPago ?? 1) as 1 | 2 | 3,
    receptorRut: c.receptorSnapshot.rut,
    direccionId:
      cliente?.direcciones.find((d) => d.direccion === c.receptorSnapshot.direccion)?.id ?? '',
    contacto: c.receptorSnapshot.contacto ?? '',
    lineas: c.items.map((i) => ({
      clave: nuevaClave(),
      productoId: i.productoId ?? undefined,
      codigo: i.codigo ?? '',
      nombre: i.nombre,
      descripcion: i.descripcion ?? '',
      cantidad: String(i.cantidad),
      unidad: i.unidad ?? '',
      precio: String(i.precioUnitario).replace('.', ','),
      descuentoPct: i.descuentoPct ? String(i.descuentoPct) : '',
      exento: i.exento,
    })),
    descuentoGlobalPct: c.descuentoGlobalPct ? String(c.descuentoGlobalPct) : '',
    preciosConIva: false,
    condiciones: c.condiciones ?? '',
    observaciones: c.observaciones ?? '',
    ocNumero: c.ocNumero ?? '',
    ocFecha: c.ocFecha ? c.ocFecha.slice(0, 10) : '',
  };
}

/** El modelo de la emisión calcula igual: una cotización es una factura sin tipo ni referencias. */
function comoDte(f: FormCotizacion): FormDte {
  return {
    ...f,
    tipoDte: 33,
    fechaVencimiento: '',
    referencias: [],
    indTraslado: '',
    tipoDespacho: '',
    amparaTraslado: false,
    transporte: transporteVacio(),
  };
}

export function Cotizar() {
  const { emisor } = useEmisor();
  const creaClientes = useSesion().tiene('ventas:crear');
  const navegar = useNavigate();
  const { id: editarId } = useParams();
  const [form, setForm] = useState<FormCotizacion>(() => formInicial(emisor));
  const [cliente, setCliente] = useState<Empresa | null>(null);
  const [nuevoCliente, setNuevoCliente] = useState(false);
  const [cargando, setCargando] = useState(!!editarId);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const calculo = useMemo(() => calcular(comoDte(form)), [form]);
  const t = calculo.resultado.totales;
  const cambiar = (parcial: Partial<FormCotizacion>) => setForm((f) => ({ ...f, ...parcial }));
  const cambiarLinea = (clave: string, parcial: Partial<LineaForm>) =>
    setForm((f) => ({
      ...f,
      lineas: f.lineas.map((l) => (l.clave === clave ? { ...l, ...parcial } : l)),
    }));

  const elegirCliente = (e: Empresa) => {
    setCliente(e);
    setForm((f) => ({
      ...f,
      receptorRut: e.rut ?? '',
      direccionId: e.direcciones.find((d) => d.esPrincipal)?.id ?? e.direcciones[0]?.id ?? '',
      contacto: '',
      formaPago: e.condicionPago === 'credito' ? 2 : 1,
    }));
  };

  useEffect(() => {
    if (!editarId) return;
    void (async () => {
      try {
        const c = await get<Cotizacion>(`/cotizaciones/${editarId}`);
        const empresa = await get<Empresa>(
          `/empresas/por-rut/${encodeURIComponent(c.receptorSnapshot.rut)}?emisorId=${emisor.id}`,
        ).catch(() => null);
        if (empresa) setCliente(empresa);
        setForm(formDesdeCotizacion(c, empresa));
      } catch (e) {
        setError(mensajeDeError(e));
      } finally {
        setCargando(false);
      }
    })();
  }, [editarId]);

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      const base = cuerpoDte(comoDte(form), emisor.id, false);
      const comun = {
        fechaEmision: form.fechaEmision,
        vigenteHasta: form.vigenteHasta || null,
        formaPago: form.formaPago,
        receptor: base.receptor,
        items: base.items,
        descuentoGlobalPorcentaje: (base.descuentoGlobalPorcentaje as number | undefined) ?? null,
        condiciones: form.condiciones.trim() || null,
        observaciones: form.observaciones.trim() || null,
        ordenCompra: form.ocNumero.trim()
          ? { numero: form.ocNumero.trim(), ...(form.ocFecha ? { fecha: form.ocFecha } : {}) }
          : null,
      };
      if (editarId) {
        await patch(`/cotizaciones/${editarId}`, comun);
        navegar(`/cotizaciones/${editarId}`);
        return;
      }
      const sinNulos = Object.fromEntries(Object.entries(comun).filter(([, v]) => v !== null));
      const creada = await post<{ id: string }>('/cotizaciones', {
        emisorId: emisor.id,
        ...sinNulos,
      });
      navegar(`/cotizaciones/${creada.id}`);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <div>
          <Link to="/cotizaciones" className="tenue">
            ← Cotizaciones
          </Link>
          <h1>{editarId ? 'Editar cotización' : 'Nueva cotización'}</h1>
        </div>
      </div>
      {cargando && <Aviso tipo="info">Cargando la cotización…</Aviso>}

      <section className="tarjeta">
        <h2>1 · Cliente</h2>
        {cargando ? null : !cliente ? (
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
                {cliente.contactos[0]?.email ??
                  cliente.correosDte.find((c) => c.activo)?.email ??
                  'sin correo'}
              </div>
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
        <h2>2 · Datos de la cotización</h2>
        <div className="fila">
          <Campo etiqueta="Fecha" ancho="corto">
            <input
              type="date"
              value={form.fechaEmision}
              onChange={(e) => cambiar({ fechaEmision: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Válida hasta" ancho="corto" ayuda="Vacío: sin plazo">
            <input
              type="date"
              value={form.vigenteHasta}
              min={form.fechaEmision}
              onChange={(e) => cambiar({ vigenteHasta: e.target.value })}
            />
          </Campo>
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
        </div>
      </section>

      <section className="tarjeta">
        <div className="titulo">
          <h2>3 · Detalle</h2>
          <label className="interruptor">
            <input
              type="checkbox"
              checked={form.preciosConIva}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  preciosConIva: e.target.checked,
                  lineas: lineasConIva(f.lineas, e.target.checked),
                }))
              }
            />
            Escribir precios con IVA incluido
          </label>
        </div>
        <TablaLineas
          lineas={form.lineas}
          montos={calculo.resultado.lineas.map((l) => l.monto)}
          preciosConIva={form.preciosConIva}
          cambiarLinea={cambiarLinea}
          quitar={(clave) =>
            setForm((f) => ({ ...f, lineas: f.lineas.filter((x) => x.clave !== clave) }))
          }
          agregar={() => setForm((f) => ({ ...f, lineas: [...f.lineas, lineaVacia()] }))}
          agregarProducto={(p) =>
            setForm((f) => ({
              ...f,
              lineas: [
                ...f.lineas.filter((l) => l.nombre || l.precio || l.codigo),
                lineaDesdeProducto(p, f.preciosConIva),
              ],
            }))
          }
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
        <h2>4 · Textos</h2>
        <Campo
          etiqueta="Condiciones para el cliente"
          ayuda="Van en el PDF: plazos de entrega, validez, forma de pago…"
        >
          <textarea
            rows={3}
            value={form.condiciones}
            maxLength={2000}
            onChange={(e) => cambiar({ condiciones: e.target.value })}
          />
        </Campo>
        <Campo etiqueta="Notas internas" ayuda="No van al PDF ni al correo">
          <textarea
            rows={2}
            value={form.observaciones}
            maxLength={2000}
            onChange={(e) => cambiar({ observaciones: e.target.value })}
          />
        </Campo>
        <div className="fila">
          <Campo
            etiqueta="Orden de compra del cliente"
            ancho="corto"
            ayuda="Al facturar va como referencia 801"
          >
            <input
              value={form.ocNumero}
              maxLength={18}
              placeholder="N° de OC"
              onChange={(e) => cambiar({ ocNumero: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Fecha de la OC" ancho="corto" ayuda="Vacía: la de la cotización">
            <input
              type="date"
              value={form.ocFecha}
              onChange={(e) => cambiar({ ocFecha: e.target.value })}
            />
          </Campo>
        </div>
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
              className="primario"
              disabled={guardando || cargando || calculo.errores.length > 0}
              onClick={() => void guardar()}
            >
              {guardando ? 'Guardando…' : editarId ? 'Guardar cambios' : 'Guardar cotización'}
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
    </div>
  );
}
