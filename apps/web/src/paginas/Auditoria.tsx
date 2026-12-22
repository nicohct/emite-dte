import { History } from 'lucide-react';
import { useState } from 'react';
import { get } from '../api';
import { Aviso, Cargando, Modal } from '../componentes';
import { fechaHora } from '../formato';
import { useCarga } from '../hooks';
import type { Pagina, RegistroAuditoria } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';

const ACCIONES: Record<string, string> = {
  crear: 'Creó',
  actualizar: 'Modificó',
  eliminar: 'Eliminó',
  importar: 'Importó',
  fusionar: 'Fusionó',
};

/** Nombre legible de la tabla: «ordenes_compra» → «órdenes de compra». */
const TABLAS: Record<string, string> = {
  productos: 'Productos',
  empresas: 'Clientes y proveedores',
  cotizaciones: 'Cotizaciones',
  ordenes_compra: 'Órdenes de compra',
  emisores: 'Emisores',
  usuarios: 'Usuarios',
  roles: 'Roles',
  webhooks: 'Webhooks',
  plantillas: 'Plantillas',
  importaciones: 'Importaciones',
  gastos: 'Gastos',
  cartolas: 'Cartolas bancarias',
  cuentas_contables: 'Plan de cuentas',
  asientos: 'Asientos contables',
};

const nombreTabla = (t: string) => TABLAS[t] ?? t.replace(/_/g, ' ');

/**
 * Registro de cambios (auditoría): qué se creó o modificó en catálogos y configuración, cuándo y
 * quién. Es de toda la instalación, por eso sólo lo ve administración. Lo emitido al SII tiene su
 * propio historial en cada documento.
 */
export function Auditoria() {
  const [tabla, setTabla] = useState('');
  const [accion, setAccion] = useState('');
  const [actorTipo, setActorTipo] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [mas, setMas] = useState<RegistroAuditoria[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [viendo, setViendo] = useState<RegistroAuditoria | null>(null);
  const tablas = useCarga(() => get<string[]>('/auditoria/tablas'), []);
  const consulta =
    '/auditoria?limit=50' +
    (tabla ? `&tabla=${encodeURIComponent(tabla)}` : '') +
    (accion ? `&accion=${accion}` : '') +
    (actorTipo ? `&actorTipo=${actorTipo}` : '') +
    (desde ? `&desde=${desde}` : '') +
    (hasta ? `&hasta=${hasta}` : '');
  const lista = useCarga(async () => {
    const p = await get<Pagina<RegistroAuditoria>>(consulta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [consulta]);
  const filas = [...(lista.datos ?? []), ...mas];
  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<RegistroAuditoria>>(`${consulta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };

  const claseSelect = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
  const columnas: ColumnaTabla<RegistroAuditoria>[] = [
    {
      clave: 'cuando',
      titulo: 'Cuándo',
      fija: true,
      celda: (r) => <span className="whitespace-nowrap">{fechaHora(r.en)}</span>,
    },
    {
      clave: 'quien',
      titulo: 'Quién',
      celda: (r) =>
        r.actor ??
        (r.actorTipo === 'sistema'
          ? 'El sistema'
          : `${r.actorTipo === 'api_key' ? 'API key' : 'Usuario'} ${r.actorId ?? ''}`),
    },
    {
      clave: 'que',
      titulo: 'Qué',
      principal: true,
      celda: (r) => (
        <div className="grid">
          <span>
            {ACCIONES[r.accion] ?? r.accion} · {nombreTabla(r.tabla)}
          </span>
          <span className="font-mono text-xs text-muted-foreground">{r.registroId}</span>
        </div>
      ),
    },
    {
      clave: 'campos',
      titulo: 'Campos',
      celda: (r) => (
        <span className="text-muted-foreground">
          {r.campos.slice(0, 6).join(', ')}
          {r.campos.length > 6 ? ` y ${r.campos.length - 6} más` : ''}
        </span>
      ),
    },
  ];

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Registro de cambios"
        descripcion="Cada cambio de catálogos y configuración queda aquí con quién lo hizo y cómo estaba antes; no se edita ni se borra. Es de toda la instalación (todas las empresas). Lo que pasa con un documento ante el SII está en el historial del propio documento."
      />
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="auditoria"
        columnas={columnas}
        filas={filas}
        idDe={(r) => r.id}
        etiquetaDe={(r) => `${ACCIONES[r.accion] ?? r.accion} ${nombreTabla(r.tabla)}`}
        alAbrirFila={(r) => setViendo(r)}
        cargando={lista.cargando}
        filtros={
          <>
            <select
              aria-label="Qué"
              className={claseSelect}
              value={tabla}
              onChange={(e) => setTabla(e.target.value)}
            >
              <option value="">Todo</option>
              {(tablas.datos ?? []).map((t) => (
                <option key={t} value={t}>
                  {nombreTabla(t)}
                </option>
              ))}
            </select>
            <select
              aria-label="Acción"
              className={claseSelect}
              value={accion}
              onChange={(e) => setAccion(e.target.value)}
            >
              <option value="">Toda acción</option>
              {Object.entries(ACCIONES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="Quién"
              className={claseSelect}
              value={actorTipo}
              onChange={(e) => setActorTipo(e.target.value)}
            >
              <option value="">Cualquiera</option>
              <option value="usuario">Personas</option>
              <option value="api_key">Integraciones (API key)</option>
              <option value="sistema">El sistema</option>
            </select>
            <label className="flex items-center gap-2 text-sm">
              Desde
              <Entrada
                type="date"
                className="w-auto"
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              Hasta
              <Entrada
                type="date"
                className="w-auto"
                value={hasta}
                onChange={(e) => setHasta(e.target.value)}
              />
            </label>
          </>
        }
        vacio={
          lista.datos && <EstadoVacio icono={History} titulo="Sin cambios con estos filtros" />
        }
        pie={
          cursor && (
            <Boton className="justify-self-start" onClick={() => void cargarMas()}>
              Cargar más
            </Boton>
          )
        }
      />
      {viendo && (
        <Modal
          titulo={`${ACCIONES[viendo.accion] ?? viendo.accion} · ${nombreTabla(viendo.tabla)}`}
          alCerrar={() => setViendo(null)}
          ancho={820}
        >
          <DetalleCambio r={viendo} />
        </Modal>
      )}
    </div>
  );
}

/** Cada campo que cambió con su valor antes y después. */
function DetalleCambio({ r }: { r: RegistroAuditoria }) {
  const antes = (r.antes ?? {}) as Record<string, unknown>;
  const despues = (r.despues ?? {}) as Record<string, unknown>;
  const valor = (v: unknown) =>
    v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 1);
  return (
    <div className="pila">
      <p className="tenue">
        {fechaHora(r.en)} · {r.actor ?? r.actorTipo} · registro{' '}
        <span className="mono">{r.registroId}</span>
      </p>
      {r.campos.length === 0 ? (
        <p className="tenue">Sin campos distintos.</p>
      ) : (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Campo</th>
                <th>Antes</th>
                <th>Después</th>
              </tr>
            </thead>
            <tbody>
              {r.campos.map((c) => (
                <tr key={c}>
                  <td className="mono">{c}</td>
                  <td className="tenue prelinea">{valor(antes[c])}</td>
                  <td className="prelinea">{valor(despues[c])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
