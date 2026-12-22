import { useState } from 'react';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { fechaHora, rut } from '../formato';
import { useCarga, useEmisor } from '../hooks';
import type { AlcanceApiKey, ApiKey } from '../tipos';
import { SecretoUnaVez } from './Usuarios';
import { useConfirmar } from '../ui/confirmacion';

const ALCANCES: Record<AlcanceApiKey, string> = {
  'dte:leer': 'Leer documentos, estados, PDF y XML',
  'dte:emitir': 'Crear y emitir documentos, reenviar al SII y por correo',
  'cotizaciones:escribir': 'Crear y editar cotizaciones (un CRM), sin emitir documentos',
  'catalogo:leer': 'Leer clientes y productos',
  'catalogo:escribir': 'Crear, editar e importar clientes y productos',
};

export function Integraciones() {
  const confirmar = useConfirmar();
  const { emisor } = useEmisor();
  const lista = useCarga(() => get<ApiKey[]>(`/emisores/${emisor.id}/api-keys`), [emisor.id]);
  const [nueva, setNueva] = useState(false);
  const [creada, setCreada] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const revocar = async (k: ApiKey) => {
    if (
      !(await confirmar({
        titulo: `¿Revocar la clave «${k.nombre}»?`,
        descripcion:
          'El sistema que la usa dejará de funcionar de inmediato. No se puede deshacer.',
        confirmar: 'Revocar',
        peligro: true,
      }))
    ) {
      return;
    }
    setError(null);
    try {
      await post(`/api-keys/${k.id}/revocar`);
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Integraciones (API keys)</h1>
        <button className="primario" onClick={() => setNueva(true)}>
          Nueva API key
        </button>
      </div>
      <p className="tenue">
        Claves para que otros sistemas (tienda, CRM, contabilidad) emitan o consulten documentos de{' '}
        <strong>{emisor.razonSocial}</strong> ({rut(emisor.rut)}). Cada clave sólo ve este emisor y
        sólo puede lo que indican sus alcances. Se usa como{' '}
        <code>Authorization: Bearer edte_…</code>.
      </p>
      <Aviso>{error ?? lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Clave</th>
              <th>Alcances</th>
              <th>Último uso</th>
              <th>Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(lista.datos ?? []).map((k) => (
              <tr key={k.id} className={k.activo ? '' : 'inactiva'}>
                <td>{k.nombre}</td>
                <td className="mono">{k.prefijo}…</td>
                <td>
                  {k.alcances.map((a) => (
                    <span key={a} className="insignia gris" title={ALCANCES[a]}>
                      {a}
                    </span>
                  ))}
                </td>
                <td className="tenue">
                  {k.ultimoUsoEn ? (
                    <>
                      {fechaHora(k.ultimoUsoEn)}
                      {k.ultimoUsoIp && <div>desde {k.ultimoUsoIp}</div>}
                    </>
                  ) : (
                    'Nunca'
                  )}
                </td>
                <td>
                  {k.revocadaEn ? (
                    <span className="insignia rojo" title={fechaHora(k.revocadaEn)}>
                      Revocada
                    </span>
                  ) : (
                    <span className="insignia verde">Activa</span>
                  )}
                </td>
                <td>{!k.revocadaEn && <button onClick={() => void revocar(k)}>Revocar</button>}</td>
              </tr>
            ))}
            {lista.datos?.length === 0 && (
              <tr>
                <td colSpan={6} className="tenue">
                  Este emisor no tiene API keys.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {nueva && (
        <Modal titulo="Nueva API key" alCerrar={() => setNueva(false)} ancho={600}>
          <FormApiKey
            emisorId={emisor.id}
            alCrear={(clave) => {
              setNueva(false);
              setCreada(clave);
              lista.recargar();
            }}
          />
        </Modal>
      )}
      {creada && (
        <Modal titulo="API key creada" alCerrar={() => setCreada(null)} ancho={680}>
          <SecretoUnaVez
            texto={creada}
            explicacion={
              <>
                Cópiela ahora y guárdela en la configuración del sistema que la usará: no se volverá
                a mostrar. Si se pierde o se filtra, revóquela y cree otra.
              </>
            }
          />
        </Modal>
      )}
    </div>
  );
}

function FormApiKey({ emisorId, alCrear }: { emisorId: string; alCrear: (clave: string) => void }) {
  const [nombre, setNombre] = useState('');
  const [alcances, setAlcances] = useState<AlcanceApiKey[]>(['dte:leer']);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const crear = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<{ clave: string }>(`/emisores/${emisorId}/api-keys`, {
        nombre,
        alcances,
      });
      alCrear(r.clave);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="pila">
      <Campo etiqueta="Sistema que la usará" ayuda="Por ejemplo: «Tienda web» o «CRM»">
        <input value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} />
      </Campo>
      <fieldset>
        <legend>Alcances (sólo lo necesario)</legend>
        {(Object.keys(ALCANCES) as AlcanceApiKey[]).map((a) => (
          <label key={a} className="interruptor">
            <input
              type="checkbox"
              checked={alcances.includes(a)}
              onChange={(e) =>
                setAlcances((xs) => (e.target.checked ? [...xs, a] : xs.filter((x) => x !== a)))
              }
            />
            <code>{a}</code> — {ALCANCES[a]}
          </label>
        ))}
      </fieldset>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={ocupado || !nombre.trim() || alcances.length === 0}
          onClick={() => void crear()}
        >
          Crear
        </button>
      </div>
    </div>
  );
}
