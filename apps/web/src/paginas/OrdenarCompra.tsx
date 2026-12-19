import { calcularTotalesCompra } from '@emite-dte/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get, mensajeDeError, patch, post } from '../api';
import { Aviso, BuscadorEmpresa, Campo, Modal } from '../componentes';
import { TablaLineas, lineaDesdeProducto } from '../emision/Lineas';
import { leerNumero, lineaVacia, nuevaClave, type LineaForm } from '../emision/modelo';
import { hoyChile, monto } from '../formato';
import { useEmisor, useSesion } from '../hooks';
import type { Empresa, OrdenCompra, PrecioCompra } from '../tipos';
import { FormEmpresa } from './Empresas';
import { idProveedor } from './OrdenesCompra';

const MONEDAS = ['CLP', 'USD', 'EUR', 'CNY', 'GBP', 'JPY', 'BRL', 'ARS', 'MXN', 'PEN'];
const INCOTERMS = ['EXW', 'FCA', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP', 'FAS', 'FOB', 'CFR', 'CIF'];

interface FormOrden {
  fechaEmision: string;
  fechaEntrega: string;
  lugarEntrega: string;
  moneda: string;
  tipoCambio: string;
  incoterm: string;
  formaPago: 1 | 2 | 3;
  contacto: string;
  lineas: LineaForm[];
  descuentoGlobalPct: string;
  condiciones: string;
  observaciones: string;
}

function formInicial(): FormOrden {
  return {
    fechaEmision: hoyChile(),
    fechaEntrega: '',
    lugarEntrega: '',
    moneda: 'CLP',
    tipoCambio: '',
    incoterm: '',
    formaPago: 1,
    contacto: '',
    lineas: [lineaVacia()],
    descuentoGlobalPct: '',
    condiciones: '',
    observaciones: '',
  };
}

const texto = (n: number | null | undefined) => (n ? String(n).replace('.', ',') : '');

function formDesdeOrden(o: OrdenCompra): FormOrden {
  return {
    fechaEmision: o.fechaEmision.slice(0, 10),
    fechaEntrega: o.fechaEntrega ? o.fechaEntrega.slice(0, 10) : '',
    lugarEntrega: o.lugarEntrega ?? '',
    moneda: o.moneda,
    tipoCambio: texto(o.tipoCambio),
    incoterm: o.incoterm ?? '',
    formaPago: (o.formaPago ?? 1) as 1 | 2 | 3,
    contacto: o.proveedorSnapshot.contacto ?? '',
    lineas: o.items.map((i) => ({
      clave: nuevaClave(),
      productoId: i.productoId ?? undefined,
      codigo: i.codigo ?? '',
      nombre: i.nombre,
      descripcion: i.descripcion ?? '',
      cantidad: String(i.cantidad).replace('.', ','),
      unidad: i.unidad ?? '',
      precio: String(i.precioUnitario).replace('.', ','),
      descuentoPct: texto(i.descuentoPct),
      exento: i.exento,
    })),
    descuentoGlobalPct: texto(o.descuentoGlobalPct),
    condiciones: o.condiciones ?? '',
    observaciones: o.observaciones ?? '',
  };
}

/** Totales en vivo con las mismas reglas que el servidor, y lo que impide guardar. */
function calcular(form: FormOrden, proveedor: Empresa | null) {
  const errores: string[] = [];
  const items = form.lineas.map((l, i) => {
    const cantidad = leerNumero(l.cantidad);
    const precio = leerNumero(l.precio);
    const descuento = l.descuentoPct ? leerNumero(l.descuentoPct) : undefined;
    if (!l.nombre.trim()) errores.push(`Línea ${i + 1}: falta el nombre`);
    if (!(cantidad > 0)) errores.push(`Línea ${i + 1}: cantidad inválida`);
    if (!(precio >= 0)) errores.push(`Línea ${i + 1}: precio inválido`);
    if (descuento !== undefined && !(descuento >= 0 && descuento <= 100)) {
      errores.push(`Línea ${i + 1}: descuento inválido`);
    }
    return {
      nombre: l.nombre.trim(),
      cantidad: cantidad > 0 ? cantidad : 0,
      precioUnitario: precio >= 0 ? precio : 0,
      descuentoPorcentaje: descuento !== undefined && descuento >= 0 ? descuento : undefined,
      exento: l.exento,
    };
  });
  const dg = form.descuentoGlobalPct ? leerNumero(form.descuentoGlobalPct) : 0;
  if (!(dg >= 0 && dg <= 100)) errores.push('Descuento global inválido');
  if (form.moneda !== 'CLP' && form.tipoCambio && !(leerNumero(form.tipoCambio) > 0)) {
    errores.push('Tipo de cambio inválido');
  }
  if (form.fechaEntrega && form.fechaEntrega < form.fechaEmision) {
    errores.push('La entrega es anterior a la fecha de la orden');
  }
  if (!proveedor) errores.push('Elija el proveedor');
  if (form.lineas.length === 0) errores.push('Agregue al menos una línea');
  const resultado = calcularTotalesCompra(items, {
    moneda: form.moneda,
    descuentoGlobalPorcentaje: dg > 0 && dg <= 100 ? dg : undefined,
  });
  return { resultado, errores, items, descuento: dg > 0 && dg <= 100 ? dg : null };
}

export function OrdenarCompra() {
  const { emisor } = useEmisor();
  const creaEmpresas = useSesion().puede('catalogo:escribir');
  const navegar = useNavigate();
  const { id: editarId } = useParams();
  const [form, setForm] = useState<FormOrden>(formInicial);
  const [proveedor, setProveedor] = useState<Empresa | null>(null);
  const [nuevoProveedor, setNuevoProveedor] = useState(false);
  const [cargando, setCargando] = useState(!!editarId);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const calculo = useMemo(() => calcular(form, proveedor), [form, proveedor]);
  const t = calculo.resultado.totales;
  const enMoneda = (n: number | undefined) => (n === undefined ? '' : monto(n, form.moneda));
  const cambiar = (parcial: Partial<FormOrden>) => setForm((f) => ({ ...f, ...parcial }));
  const cambiarLinea = (clave: string, parcial: Partial<LineaForm>) =>
    setForm((f) => ({
      ...f,
      lineas: f.lineas.map((l) => (l.clave === clave ? { ...l, ...parcial } : l)),
    }));

  /** Último precio pagado a este proveedor, si fue en la misma moneda y la línea sigue sin precio. */
  const proponerPrecio = async (clave: string, productoId: string) => {
    if (!proveedor) return;
    const [ultimo] = await get<PrecioCompra[]>(
      `/inventario/precios-compra?emisorId=${emisor.id}&productoId=${productoId}&proveedorId=${proveedor.id}`,
    ).catch(() => []);
    if (!ultimo) return;
    setForm((f) =>
      f.moneda !== ultimo.moneda
        ? f
        : {
            ...f,
            lineas: f.lineas.map((l) =>
              l.clave === clave && !l.precio
                ? {
                    ...l,
                    precio: String(ultimo.precioUnitario).replace('.', ','),
                    descuentoPct: ultimo.descuentoPct
                      ? String(ultimo.descuentoPct).replace('.', ',')
                      : l.descuentoPct,
                  }
                : l,
            ),
          },
    );
  };

  const elegirProveedor = (e: Empresa) => {
    setProveedor(e);
    setForm((f) => ({
      ...f,
      contacto: '',
      formaPago: e.condicionPago === 'credito' ? 2 : 1,
      // Un proveedor del extranjero factura en su moneda; se propone el dólar.
      ...(e.codigoPais !== 'CL' && f.moneda === 'CLP' ? { moneda: 'USD' } : {}),
    }));
  };

  useEffect(() => {
    if (!editarId) return;
    void (async () => {
      try {
        const o = await get<OrdenCompra>(`/ordenes-compra/${editarId}`);
        setProveedor(await get<Empresa>(`/empresas/${o.proveedorId}`).catch(() => null));
        setForm(formDesdeOrden(o));
      } catch (e) {
        setError(mensajeDeError(e));
      } finally {
        setCargando(false);
      }
    })();
  }, [editarId]);

  const guardar = async () => {
    if (!proveedor) return;
    setGuardando(true);
    setError(null);
    try {
      const extranjera = form.moneda !== 'CLP';
      const comun = {
        proveedorId: proveedor.id,
        contacto: form.contacto || null,
        fechaEmision: form.fechaEmision,
        fechaEntrega: form.fechaEntrega || null,
        lugarEntrega: form.lugarEntrega.trim() || null,
        moneda: form.moneda,
        tipoCambio: extranjera && form.tipoCambio ? leerNumero(form.tipoCambio) : null,
        incoterm: form.incoterm || null,
        formaPago: form.formaPago,
        items: form.lineas.map((l, i) => ({
          ...(l.productoId ? { productoId: l.productoId } : {}),
          ...(l.codigo.trim() ? { codigo: l.codigo.trim() } : {}),
          nombre: l.nombre.trim(),
          ...(l.descripcion.trim() ? { descripcion: l.descripcion.trim() } : {}),
          cantidad: calculo.items[i]!.cantidad,
          ...(l.unidad.trim() ? { unidad: l.unidad.trim() } : {}),
          precioUnitario: calculo.items[i]!.precioUnitario,
          ...(calculo.items[i]!.descuentoPorcentaje !== undefined
            ? { descuentoPorcentaje: calculo.items[i]!.descuentoPorcentaje }
            : {}),
          exento: l.exento,
        })),
        descuentoGlobalPorcentaje: calculo.descuento,
        condiciones: form.condiciones.trim() || null,
        observaciones: form.observaciones.trim() || null,
      };
      if (editarId) {
        await patch(`/ordenes-compra/${editarId}`, comun);
        navegar(`/ordenes-compra/${editarId}`);
        return;
      }
      const sinNulos = Object.fromEntries(Object.entries(comun).filter(([, v]) => v !== null));
      const creada = await post<{ id: string }>('/ordenes-compra', {
        emisorId: emisor.id,
        ...sinNulos,
      });
      navegar(`/ordenes-compra/${creada.id}`);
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
          <Link to="/ordenes-compra" className="tenue">
            ← Órdenes de compra
          </Link>
          <h1>{editarId ? 'Editar orden de compra' : 'Nueva orden de compra'}</h1>
        </div>
      </div>
      {cargando && <Aviso tipo="info">Cargando la orden…</Aviso>}

      <section className="tarjeta">
        <h2>1 · Proveedor</h2>
        {cargando ? null : !proveedor ? (
          <div className="fila">
            <div className="crece">
              <BuscadorEmpresa proveedor alElegir={elegirProveedor} autoFocus />
            </div>
            {creaEmpresas && (
              <button onClick={() => setNuevoProveedor(true)}>Nuevo proveedor</button>
            )}
          </div>
        ) : (
          <div className="cliente-elegido">
            <div>
              <strong>{proveedor.razonSocial}</strong> ·{' '}
              {idProveedor({
                rut: proveedor.rut ?? undefined,
                idExtranjero: proveedor.idExtranjero ?? undefined,
              })}
              {proveedor.codigoPais !== 'CL' && (
                <span className="insignia gris">{proveedor.codigoPais}</span>
              )}
              <div className="tenue">
                {proveedor.contactos[0]?.email ??
                  proveedor.correosDte.find((c) => c.activo)?.email ??
                  'sin correo'}
              </div>
            </div>
            <div className="fila">
              {proveedor.contactos.length > 0 && (
                <Campo etiqueta="Contacto">
                  <select
                    value={form.contacto}
                    onChange={(e) => cambiar({ contacto: e.target.value })}
                  >
                    <option value="">{proveedor.contactos[0]?.nombre} (predeterminado)</option>
                    {proveedor.contactos.slice(1).map((c) => (
                      <option key={c.id} value={c.nombre}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
              )}
              <button className="enlace" onClick={() => setProveedor(null)}>
                Cambiar
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="tarjeta">
        <h2>2 · Datos de la orden</h2>
        <div className="fila">
          <Campo etiqueta="Fecha" ancho="corto">
            <input
              type="date"
              value={form.fechaEmision}
              onChange={(e) => cambiar({ fechaEmision: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Entrega" ancho="corto" ayuda="Vacío: sin fecha">
            <input
              type="date"
              value={form.fechaEntrega}
              min={form.fechaEmision}
              onChange={(e) => cambiar({ fechaEntrega: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Lugar de entrega" ancho="largo">
            <input
              value={form.lugarEntrega}
              maxLength={200}
              placeholder={`${emisor.direccion}, ${emisor.comuna}`}
              onChange={(e) => cambiar({ lugarEntrega: e.target.value })}
            />
          </Campo>
        </div>
        <div className="fila">
          <Campo
            etiqueta="Moneda"
            ancho="corto"
            ayuda={form.moneda === 'CLP' ? 'Con IVA' : 'Sin IVA: se paga en la aduana'}
          >
            <select value={form.moneda} onChange={(e) => cambiar({ moneda: e.target.value })}>
              {MONEDAS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Campo>
          {form.moneda !== 'CLP' && (
            <>
              <Campo etiqueta="Tipo de cambio" ancho="corto" ayuda="Pesos por unidad; opcional">
                <input
                  className="num"
                  inputMode="decimal"
                  value={form.tipoCambio}
                  onChange={(e) => cambiar({ tipoCambio: e.target.value })}
                />
              </Campo>
              <Campo etiqueta="Incoterm" ancho="corto">
                <select
                  value={form.incoterm}
                  onChange={(e) => cambiar({ incoterm: e.target.value })}
                >
                  <option value="">—</option>
                  {INCOTERMS.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </select>
              </Campo>
            </>
          )}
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
        <h2>3 · Detalle</h2>
        <p className="tenue">
          Del catálogo se toman el nombre, el código y la unidad; el precio es el de compra y se
          escribe aquí{form.moneda === 'CLP' ? ', neto' : ` en ${form.moneda}`}.
        </p>
        <TablaLineas
          lineas={form.lineas}
          montos={calculo.resultado.lineas.map((l) => l.monto)}
          preciosConIva={false}
          tituloPrecio={form.moneda === 'CLP' ? 'Precio neto' : `Precio ${form.moneda}`}
          formatoMonto={enMoneda}
          cambiarLinea={cambiarLinea}
          quitar={(clave) =>
            setForm((f) => ({ ...f, lineas: f.lineas.filter((x) => x.clave !== clave) }))
          }
          agregar={() => setForm((f) => ({ ...f, lineas: [...f.lineas, lineaVacia()] }))}
          agregarProducto={(p) => {
            // El precio del catálogo es de venta: el de compra se escribe o se propone el último
            // pagado a este proveedor.
            const linea = { ...lineaDesdeProducto(p, false), precio: '' };
            setForm((f) => ({
              ...f,
              lineas: [...f.lineas.filter((l) => l.nombre || l.precio || l.codigo), linea],
            }));
            void proponerPrecio(linea.clave, p.id);
          }}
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
          etiqueta="Condiciones para el proveedor"
          ayuda="Van en el PDF: despacho, embalaje, documentos que deben acompañar…"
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
      </section>

      <section className="tarjeta totales-emision">
        <dl className="totales">
          {calculo.resultado.descuentoGlobalMonto > 0 && (
            <>
              <dt>Descuento global</dt>
              <dd>−{enMoneda(calculo.resultado.descuentoGlobalMonto)}</dd>
            </>
          )}
          {t.neto > 0 && (
            <>
              <dt>Neto</dt>
              <dd>{enMoneda(t.neto)}</dd>
            </>
          )}
          {t.exento > 0 && (
            <>
              <dt>Exento</dt>
              <dd>{enMoneda(t.exento)}</dd>
            </>
          )}
          {t.iva > 0 && (
            <>
              <dt>IVA 19 %</dt>
              <dd>{enMoneda(t.iva)}</dd>
            </>
          )}
          <dt className="total">Total</dt>
          <dd className="total">{enMoneda(t.total)}</dd>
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
              {guardando ? 'Guardando…' : editarId ? 'Guardar cambios' : 'Guardar orden'}
            </button>
          </div>
        </div>
      </section>

      {nuevoProveedor && (
        <Modal titulo="Nuevo proveedor" alCerrar={() => setNuevoProveedor(false)} ancho={860}>
          <FormEmpresa
            comoProveedor
            alGuardar={(e) => {
              setNuevoProveedor(false);
              elegirProveedor(e);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
