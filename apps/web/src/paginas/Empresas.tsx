import { formatearRut, validarRut } from '@emite-dte/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, mensajeDeError, patch, post } from '../api';
import { Aviso, Campo, Cargando, ImportadorCsv, Modal } from '../componentes';
import { rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import { Th } from '../listados';
import type {
  Contacto,
  CorreoDte,
  DatosContribuyente,
  Direccion,
  Empresa,
  Pagina,
  TareaSii,
} from '../tipos';

/** Espera a que termine una tarea con el SII (unos segundos por cliente). */
async function esperarTarea(id: string): Promise<TareaSii> {
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const t = await get<TareaSii>(`/tareas-sii/${id}`);
    if (t.estado === 'completada' || t.estado === 'error') return t;
  }
}

/**
 * Consulta en el SII la casilla de intercambio del cliente y la agrega a sus correos DTE (origen
 * «sii») sin tocar los demás. Lo hace el worker con el certificado del emisor.
 */
function CasillaSii({
  emisorId,
  empresaId,
  alEncontrar,
}: {
  emisorId: string;
  empresaId: string;
  alEncontrar: (correos: CorreoDte[]) => void;
}) {
  const [estado, setEstado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const consultar = async () => {
    setError(null);
    setEstado('Consultando en el SII…');
    try {
      const tarea = await post<TareaSii>(`/emisores/${emisorId}/tareas-sii/casillas`, {
        empresaIds: [empresaId],
      });
      const fin = await esperarTarea(tarea.id);
      if (fin.estado === 'error') throw new Error(`${fin.errorCodigo}: ${fin.errorMensaje}`);
      const c = fin.avance.casillas;
      const empresa = await get<Empresa>(`/empresas/${empresaId}`);
      alEncontrar(empresa.correosDte);
      setEstado(
        c?.agregadas
          ? 'Casilla del SII agregada.'
          : c?.yaEstaban
            ? 'La casilla que registra el SII ya estaba en la lista.'
            : (fin.detalle[0]?.mensaje ?? 'El SII no registra una casilla para este RUT.'),
      );
    } catch (e) {
      setEstado(null);
      setError(mensajeDeError(e));
    }
  };
  return (
    <>
      <button onClick={() => void consultar()} disabled={estado === 'Consultando en el SII…'}>
        Consultar casilla en el SII
      </button>
      {estado && <span className="tenue"> {estado}</span>}
      <Aviso>{error}</Aviso>
    </>
  );
}

export function Empresas() {
  const { emisor } = useEmisor();
  const escribe = useSesion().puede('catalogo:escribir');
  const [q, setQ] = useState('');
  const [inactivos, setInactivos] = useState(false);
  const [editando, setEditando] = useState<Empresa | 'nueva' | null>(null);
  const [importar, setImportar] = useState(false);
  const [mas, setMas] = useState<Empresa[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [orden, setOrden] = useState('razon_social');
  const [direccion, setDireccion] = useState<'asc' | 'desc'>('asc');
  const diferido = useDiferido(q);
  const consulta =
    `/empresas?emisorId=${emisor.id}&limit=50&activo=${inactivos ? 'todos' : 'true'}` +
    `&orden=${orden}&direccion=${direccion}` +
    (diferido ? `&q=${encodeURIComponent(diferido)}` : '');
  const lista = useCarga(async () => {
    const p = await get<Pagina<Empresa>>(consulta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [consulta]);

  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<Empresa>>(`${consulta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };
  const ordenarPor = (columna: string) => {
    if (orden === columna) setDireccion((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setOrden(columna);
      setDireccion('asc');
    }
  };

  const filas = [...(lista.datos ?? []), ...mas];
  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Clientes y proveedores</h1>
        {escribe && (
          <div className="acciones">
            <button onClick={() => setImportar(true)}>Importar CSV</button>
            <button className="primario" onClick={() => setEditando('nueva')}>
              Nueva empresa
            </button>
          </div>
        )}
      </div>
      <div className="fila">
        <input
          type="search"
          className="crece"
          placeholder="Buscar por razón social o RUT…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="interruptor">
          <input
            type="checkbox"
            checked={inactivos}
            onChange={(e) => setInactivos(e.target.checked)}
          />
          Incluir inactivas
        </label>
      </div>
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <Th
                columna={{ clave: 'rut', titulo: 'RUT', orden: 'rut' }}
                orden={orden}
                direccion={direccion}
                alOrdenar={ordenarPor}
              />
              <Th
                columna={{ clave: 'razon_social', titulo: 'Razón social', orden: 'razon_social' }}
                orden={orden}
                direccion={direccion}
                alOrdenar={ordenarPor}
              />
              <th>Giro</th>
              <th>Comuna</th>
              <th>Correo DTE</th>
              <th>Pago</th>
              <th>Tipo</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((e) => (
              <tr
                key={e.id}
                className={`${escribe ? 'clicable' : ''} ${e.activo ? '' : 'inactiva'}`}
                onClick={escribe ? () => setEditando(e) : undefined}
              >
                <td className="mono">{e.rut ? rut(e.rut) : e.idExtranjero}</td>
                <td>
                  {e.esCliente ? (
                    <Link to={`/clientes/${e.id}`} onClick={(ev) => ev.stopPropagation()}>
                      {e.razonSocial}
                    </Link>
                  ) : (
                    e.razonSocial
                  )}
                </td>
                <td className="tenue">{e.giro}</td>
                <td>{e.direcciones[0]?.comuna}</td>
                <td>
                  {e.correosDte
                    .filter((c) => c.activo)
                    .map((c) => c.email)
                    .join(', ')}
                </td>
                <td>{e.condicionPago === 'credito' ? `${e.diasCredito} días` : 'Contado'}</td>
                <td>
                  {[e.esCliente && 'cliente', e.esProveedor && 'proveedor']
                    .filter(Boolean)
                    .join(', ')}
                  {e.tipoCliente === 'consumidor_final' && ' · consumidor final'}
                </td>
              </tr>
            ))}
            {lista.datos && filas.length === 0 && (
              <tr>
                <td colSpan={7} className="tenue">
                  Sin empresas{q ? ' que coincidan' : ''}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {cursor && <button onClick={() => void cargarMas()}>Cargar más</button>}

      {editando && (
        <Modal
          titulo={editando === 'nueva' ? 'Nueva empresa' : editando.razonSocial}
          alCerrar={() => setEditando(null)}
          ancho={860}
        >
          <FormEmpresa
            empresa={editando === 'nueva' ? undefined : editando}
            alGuardar={() => {
              setEditando(null);
              lista.recargar();
            }}
          />
        </Modal>
      )}
      {importar && (
        <Modal
          titulo="Importar clientes y proveedores"
          alCerrar={() => setImportar(false)}
          ancho={720}
        >
          <ImportadorCsv
            ruta="/empresas/importar"
            alTerminar={lista.recargar}
            ayuda={
              <>
                CSV con cabecera (separado por <code>;</code> o <code>,</code>, como lo guarda
                Excel). Obligatoria: <code>rut</code>. Opcionales: <code>razon_social</code>,{' '}
                <code>giro</code>, <code>direccion</code>, <code>comuna</code>, <code>ciudad</code>,{' '}
                <code>email_dte</code>, <code>tipo_cliente</code>, <code>codigo_pais</code>,{' '}
                <code>condicion_pago</code>, <code>dias_credito</code>, <code>es_cliente</code>,{' '}
                <code>es_proveedor</code>, <code>contacto</code>, <code>contacto_email</code>,{' '}
                <code>telefono</code>, <code>notas</code>. Un RUT que ya existe se actualiza con las
                columnas que traen valor.
              </>
            }
          />
        </Modal>
      )}
    </div>
  );
}

type CorreoForm = { id?: string; email: string; activo: boolean; origen?: CorreoDte['origen'] };

type DatosForm = Omit<
  Empresa,
  'id' | 'rut' | 'idExtranjero' | 'giro' | 'emailDte' | 'correosDte' | 'notas'
> & {
  rut: string;
  idExtranjero: string;
  giro: string;
  correosDte: CorreoForm[];
  notas: string;
};

function vacia(comoProveedor = false): DatosForm {
  return {
    rut: '',
    idExtranjero: '',
    razonSocial: '',
    giro: '',
    esCliente: !comoProveedor,
    esProveedor: comoProveedor,
    tipoCliente: 'empresa',
    codigoPais: 'CL',
    correosDte: [],
    condicionPago: 'contado',
    diasCredito: 0,
    notas: '',
    activo: true,
    direcciones: [{ direccion: '', comuna: '', ciudad: '', esPrincipal: true }],
    contactos: [],
  };
}

/** Falta algo de lo que el DTE lleva del receptor (mismo criterio que la API). */
function incompleto(c: DatosContribuyente): boolean {
  return !c.razonSocial || !c.giro || !c.direccion || !c.comuna;
}

/** «www.genealog.cl» de una URL, para el enlace a la fuente. */
function sitio(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const NOMBRE_CAMPO: Record<string, string> = {
  razonSocial: 'razón social',
  giro: 'giro',
  direccion: 'dirección',
  comuna: 'comuna',
  ciudad: 'ciudad',
};

/**
 * Ficha de empresa (crear o editar). Se usa también desde la emisión para crear un cliente y desde
 * la orden de compra para crear un proveedor (`comoProveedor`).
 */
export function FormEmpresa({
  empresa,
  alGuardar,
  comoProveedor = false,
}: {
  empresa?: Empresa;
  alGuardar: (e: Empresa) => void;
  comoProveedor?: boolean;
}) {
  const { emisor } = useEmisor();
  const [d, setD] = useState<DatosForm>(() =>
    empresa
      ? {
          ...empresa,
          rut: empresa.rut ?? '',
          idExtranjero: empresa.idExtranjero ?? '',
          giro: empresa.giro ?? '',
          correosDte: empresa.correosDte.map((c) => ({
            id: c.id,
            email: c.email,
            activo: c.activo,
            origen: c.origen,
          })),
          notas: empresa.notas ?? '',
        }
      : vacia(comoProveedor),
  );
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (p: Partial<DatosForm>) => setD((x) => ({ ...x, ...p }));
  const cambiarDir = (i: number, p: Partial<Direccion>) =>
    cambiar({ direcciones: d.direcciones.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const cambiarCorreo = (i: number, p: Partial<CorreoForm>) =>
    cambiar({ correosDte: d.correosDte.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const cambiarCon = (i: number, p: Partial<Contacto>) =>
    cambiar({ contactos: d.contactos.map((x, j) => (j === i ? { ...x, ...p } : x)) });

  const rutValido = !d.rut || validarRut(d.rut);
  // Un proveedor extranjero puede no tener RUT: lleva su identificación tributaria (ADR-026).
  const extranjero = d.codigoPais !== 'CL';

  // Autocompletado por RUT (ADR-027), sólo al crear: llena lo que el usuario no ha escrito.
  const [encontrado, setEncontrado] = useState<DatosContribuyente | null>(null);
  const [buscando, setBuscando] = useState<'local' | 'externo' | null>(null);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
  const consultado = useRef('');
  const rutDiferido = useDiferido(d.rut, 500);
  const completar = (c: DatosContribuyente) => {
    setEncontrado(c);
    if (c.empresaId) return;
    setD((x) => {
      const dir = x.direcciones[0];
      const dirVacia = !dir || (!dir.direccion.trim() && !dir.comuna.trim());
      return {
        ...x,
        razonSocial: x.razonSocial.trim() ? x.razonSocial : (c.razonSocial ?? ''),
        giro: x.giro.trim() ? x.giro : (c.giro ?? ''),
        direcciones:
          dirVacia && c.direccion
            ? [
                {
                  direccion: c.direccion,
                  comuna: c.comuna ?? '',
                  ciudad: c.ciudad ?? '',
                  esPrincipal: true,
                },
                ...x.direcciones.slice(1),
              ]
            : x.direcciones,
        correosDte:
          c.correoIntercambio && !x.correosDte.some((m) => m.email.trim())
            ? [{ email: c.correoIntercambio, activo: true }]
            : x.correosDte,
      };
    });
  };
  // Primero lo propio y el SII (segundos); si el RUT es nuevo y falta giro o dirección, la
  // búsqueda en la web parte sola. Una respuesta de un RUT que ya se cambió se descarta.
  const buscar = async (r: string) => {
    const url = `/emisores/${emisor.id}/contribuyentes/${encodeURIComponent(r)}`;
    setErrorBusqueda(null);
    try {
      setBuscando('local');
      const local = await get<DatosContribuyente>(url);
      if (consultado.current !== r) return;
      completar(local);
      if (local.empresaId || !local.externoDisponible || !incompleto(local)) return;
      setBuscando('externo');
      const web = await get<DatosContribuyente>(`${url}?externo=true`);
      if (consultado.current === r) completar(web);
    } catch (e) {
      if (consultado.current === r) setErrorBusqueda(mensajeDeError(e));
    } finally {
      if (consultado.current === r) setBuscando(null);
    }
  };
  useEffect(() => {
    if (empresa || extranjero || !rutDiferido || !validarRut(rutDiferido)) return;
    const r = formatearRut(rutDiferido);
    if (r === consultado.current) return;
    consultado.current = r;
    setEncontrado(null);
    void buscar(r);
  }, [rutDiferido, empresa, extranjero]);
  const usarRegistrada = async (id: string) => {
    try {
      alGuardar(await get<Empresa>(`/empresas/${id}`));
    } catch (e) {
      setErrorBusqueda(mensajeDeError(e));
    }
  };

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    const opcional = (v: string | null | undefined) => (v && v.trim() ? v.trim() : undefined);
    const cuerpo = {
      razonSocial: d.razonSocial.trim(),
      ...(extranjero || empresa?.idExtranjero
        ? { idExtranjero: opcional(d.idExtranjero) ?? null }
        : {}),
      giro: opcional(d.giro),
      esCliente: d.esCliente,
      esProveedor: d.esProveedor,
      tipoCliente: d.tipoCliente,
      codigoPais: d.codigoPais,
      correosDte: d.correosDte
        .filter((c) => c.email.trim())
        .map((c) => ({
          ...(c.id ? { id: c.id } : {}),
          email: c.email.trim().toLowerCase(),
          activo: c.activo,
        })),
      condicionPago: d.condicionPago,
      diasCredito: d.condicionPago === 'credito' ? Number(d.diasCredito) || 0 : 0,
      notas: opcional(d.notas),
      activo: d.activo,
      direcciones: d.direcciones
        .filter((x) => x.direccion.trim() || x.comuna.trim())
        .map((x) => ({
          ...(x.id ? { id: x.id } : {}),
          direccion: x.direccion.trim(),
          comuna: x.comuna.trim(),
          ciudad: opcional(x.ciudad),
          esPrincipal: x.esPrincipal,
        })),
      contactos: d.contactos
        .filter((x) => x.nombre.trim())
        .map((x) => ({
          ...(x.id ? { id: x.id } : {}),
          nombre: x.nombre.trim(),
          email: opcional(x.email),
          telefono: opcional(x.telefono),
          cargo: opcional(x.cargo),
        })),
    };
    try {
      const guardada = empresa
        ? await patch<Empresa>(`/empresas/${empresa.id}`, cuerpo)
        : await post<Empresa>('/empresas', {
            ...cuerpo,
            emisorId: emisor.id,
            ...(d.rut.trim() ? { rut: d.rut } : {}),
          });
      alGuardar(guardada);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="pila">
      <div className="fila">
        <Campo
          etiqueta="RUT"
          ancho="corto"
          ayuda={
            !rutValido
              ? 'Dígito verificador incorrecto'
              : extranjero && !empresa
                ? 'Opcional en un proveedor extranjero'
                : undefined
          }
        >
          <input
            value={empresa ? rut(d.rut) : d.rut}
            disabled={!!empresa}
            aria-invalid={!rutValido}
            placeholder="76.000.000-K"
            onChange={(e) => cambiar({ rut: e.target.value })}
          />
        </Campo>
        <Campo etiqueta="Razón social" ancho="largo">
          <input
            value={d.razonSocial}
            maxLength={100}
            onChange={(e) => cambiar({ razonSocial: e.target.value })}
          />
        </Campo>
      </div>
      {!empresa && (buscando || encontrado || errorBusqueda) && (
        <div className="pila">
          {buscando === 'local' && (
            <Aviso tipo="info">
              <span className="girando" aria-hidden="true" />
              Buscando el RUT…
            </Aviso>
          )}
          {buscando === 'externo' && (
            <Aviso tipo="info">
              <span className="girando" aria-hidden="true" />
              Buscando giro y dirección en la web; tarda unos segundos y puede seguir llenando la
              ficha…
            </Aviso>
          )}
          {encontrado?.empresaId ? (
            <Aviso tipo="alerta">
              {encontrado.razonSocial} ya está registrada con este RUT.{' '}
              <button className="enlace" onClick={() => void usarRegistrada(encontrado.empresaId!)}>
                Usar esa ficha
              </button>
            </Aviso>
          ) : encontrado && buscando !== 'local' ? (
            encontrado.fuentes.length > 0 ? (
              <div className="tenue">
                Datos tomados de (revíselos antes de guardar):
                <ul className="fuentes-rut">
                  {encontrado.fuentes.map((f) => (
                    <li key={f.referencia}>
                      {f.referencia}
                      {f.enlaces?.map((e) => (
                        <span key={e.url}>
                          {' · '}
                          <a href={e.url} target="_blank" rel="noreferrer noopener">
                            {sitio(e.url)}
                          </a>{' '}
                          ({e.campos.map((c) => NOMBRE_CAMPO[c] ?? c).join(', ')})
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
            ) : buscando ? null : (
              <span className="tenue">
                No se encontraron datos de este RUT; complete la ficha a mano.
              </span>
            )
          ) : null}
          {encontrado && !encontrado.empresaId && encontrado.externoMotivo && (
            <span className="tenue">Búsqueda web pausada: {encontrado.externoMotivo}.</span>
          )}
          {encontrado?.avisos.map((a) => (
            <span key={a} className="tenue">
              No se pudo consultar: {a}
            </span>
          ))}
          <Aviso>{errorBusqueda}</Aviso>
        </div>
      )}
      <div className="fila">
        <Campo
          etiqueta="Giro"
          ancho="largo"
          ayuda="En el documento se imprimen los primeros 40 caracteres"
        >
          <input
            value={d.giro}
            maxLength={80}
            onChange={(e) => cambiar({ giro: e.target.value })}
          />
        </Campo>
      </div>
      <div className="fila">
        <Campo etiqueta="Condición de pago" ancho="corto">
          <select
            value={d.condicionPago}
            onChange={(e) =>
              cambiar({ condicionPago: e.target.value as DatosForm['condicionPago'] })
            }
          >
            <option value="contado">Contado</option>
            <option value="credito">Crédito</option>
          </select>
        </Campo>
        {d.condicionPago === 'credito' && (
          <Campo etiqueta="Días de crédito" ancho="corto">
            <input
              type="number"
              min={0}
              max={365}
              value={d.diasCredito}
              onChange={(e) => cambiar({ diasCredito: Number(e.target.value) })}
            />
          </Campo>
        )}
        <Campo etiqueta="Tipo (RCV)" ancho="corto">
          <select
            value={d.tipoCliente}
            onChange={(e) => cambiar({ tipoCliente: e.target.value as DatosForm['tipoCliente'] })}
          >
            <option value="empresa">Empresa</option>
            <option value="consumidor_final">Consumidor final</option>
          </select>
        </Campo>
        <Campo etiqueta="País" ancho="corto" ayuda="Código ISO: CL, US, CN…">
          <input
            value={d.codigoPais}
            maxLength={2}
            onChange={(e) => cambiar({ codigoPais: e.target.value.toUpperCase() })}
          />
        </Campo>
        {extranjero && (
          <Campo
            etiqueta="Identificación tributaria"
            ayuda={!d.rut ? 'Tax ID, VAT o NIF; sin RUT, sólo puede ser proveedor' : undefined}
          >
            <input
              value={d.idExtranjero}
              maxLength={40}
              onChange={(e) => cambiar({ idExtranjero: e.target.value })}
            />
          </Campo>
        )}
      </div>
      <div className="fila">
        <label className="interruptor">
          <input
            type="checkbox"
            checked={d.esCliente}
            onChange={(e) => cambiar({ esCliente: e.target.checked })}
          />
          Cliente
        </label>
        <label className="interruptor">
          <input
            type="checkbox"
            checked={d.esProveedor}
            onChange={(e) => cambiar({ esProveedor: e.target.checked })}
          />
          Proveedor
        </label>
        <label className="interruptor">
          <input
            type="checkbox"
            checked={d.activo}
            onChange={(e) => cambiar({ activo: e.target.checked })}
          />
          Activa
        </label>
      </div>

      <h3>Direcciones</h3>
      {d.direcciones.map((x, i) => (
        <div className="fila" key={x.id ?? `n${i}`}>
          <Campo etiqueta="Dirección" ancho="largo">
            <input
              value={x.direccion}
              maxLength={70}
              onChange={(e) => cambiarDir(i, { direccion: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Comuna" ancho="corto">
            <input
              value={x.comuna}
              maxLength={20}
              onChange={(e) => cambiarDir(i, { comuna: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Ciudad" ancho="corto">
            <input
              value={x.ciudad ?? ''}
              maxLength={20}
              onChange={(e) => cambiarDir(i, { ciudad: e.target.value })}
            />
          </Campo>
          <label className="interruptor">
            <input
              type="radio"
              name="principal"
              checked={!!x.esPrincipal}
              onChange={() =>
                cambiar({
                  direcciones: d.direcciones.map((y, j) => ({ ...y, esPrincipal: j === i })),
                })
              }
            />
            Principal
          </label>
          <button
            className="boton-icono"
            aria-label="Quitar dirección"
            onClick={() => cambiar({ direcciones: d.direcciones.filter((_, j) => j !== i) })}
          >
            ×
          </button>
        </div>
      ))}
      <div>
        <button
          onClick={() =>
            cambiar({
              direcciones: [
                ...d.direcciones,
                { direccion: '', comuna: '', ciudad: '', esPrincipal: d.direcciones.length === 0 },
              ],
            })
          }
        >
          + Dirección
        </button>
      </div>

      <h3>Correos DTE</h3>
      <p className="tenue">
        Los documentos se envían a todos los correos activos (su casilla de intercambio y otros). Si
        el cliente cambia de casilla, agregue la nueva: la anterior sigue recibiendo hasta que la
        desactive.
      </p>
      {d.correosDte.map((c, i) => (
        <div className="fila" key={c.id ?? `m${i}`}>
          <Campo etiqueta="Correo" ancho="medio">
            <input
              type="email"
              value={c.email}
              maxLength={80}
              onChange={(e) => cambiarCorreo(i, { email: e.target.value })}
            />
          </Campo>
          <label>
            <input
              type="checkbox"
              checked={c.activo}
              onChange={(e) => cambiarCorreo(i, { activo: e.target.checked })}
            />{' '}
            Activo
          </label>
          {c.origen && c.origen !== 'manual' && (
            <span className="insignia">
              {c.origen === 'importacion' ? 'historial' : c.origen === 'csv' ? 'CSV' : c.origen}
            </span>
          )}
          <button
            className="boton-icono"
            aria-label="Quitar correo"
            onClick={() => cambiar({ correosDte: d.correosDte.filter((_, j) => j !== i) })}
          >
            ×
          </button>
        </div>
      ))}
      <div>
        <button
          onClick={() => cambiar({ correosDte: [...d.correosDte, { email: '', activo: true }] })}
        >
          + Correo DTE
        </button>{' '}
        {empresa && (
          <CasillaSii
            emisorId={emisor.id}
            empresaId={empresa.id}
            alEncontrar={(correos) =>
              // Sólo se suman los que la ficha no tiene: lo que el usuario está editando se respeta.
              cambiar({
                correosDte: [
                  ...d.correosDte,
                  ...correos
                    .filter((c) => !d.correosDte.some((x) => x.email === c.email))
                    .map((c) => ({ id: c.id, email: c.email, activo: c.activo, origen: c.origen })),
                ],
              })
            }
          />
        )}
      </div>

      <h3>Contactos</h3>
      {d.contactos.map((x, i) => (
        <div className="fila" key={x.id ?? `c${i}`}>
          <Campo etiqueta="Nombre" ancho="medio">
            <input
              value={x.nombre}
              maxLength={80}
              onChange={(e) => cambiarCon(i, { nombre: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Correo" ancho="medio">
            <input
              type="email"
              value={x.email ?? ''}
              onChange={(e) => cambiarCon(i, { email: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Teléfono" ancho="corto">
            <input
              value={x.telefono ?? ''}
              maxLength={20}
              onChange={(e) => cambiarCon(i, { telefono: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Cargo" ancho="corto">
            <input
              value={x.cargo ?? ''}
              maxLength={40}
              onChange={(e) => cambiarCon(i, { cargo: e.target.value })}
            />
          </Campo>
          <button
            className="boton-icono"
            aria-label="Quitar contacto"
            onClick={() => cambiar({ contactos: d.contactos.filter((_, j) => j !== i) })}
          >
            ×
          </button>
        </div>
      ))}
      <div>
        <button onClick={() => cambiar({ contactos: [...d.contactos, { nombre: '' }] })}>
          + Contacto
        </button>
      </div>

      <Campo etiqueta="Notas">
        <textarea
          rows={2}
          value={d.notas}
          maxLength={2000}
          onChange={(e) => cambiar({ notas: e.target.value })}
        />
      </Campo>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={guardando || !d.razonSocial.trim() || !d.rut || !rutValido}
          onClick={() => void guardar()}
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  );
}
