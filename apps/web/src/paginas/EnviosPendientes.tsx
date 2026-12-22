import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Cargando, Estado } from '../componentes';
import { fecha, fechaHora, nombreTipo, pesos } from '../formato';
import { useCarga, useEmisor, useIntervalo, useSesion } from '../hooks';
import type { EstadoDte } from '../tipos';

export interface EnvioPendiente {
  dteId: string;
  tipoDte: number;
  folio: number;
  fechaEmision: string;
  estado: EstadoDte;
  receptor: string | null;
  montoTotal: number;
  emitidoEn: string;
  envioId: string | null;
  envioEstado: string | null;
  trackId: string | null;
  intentos: number;
  ultimoError: string | null;
  envioActualizadoEn: string | null;
  envioEnCola: boolean;
  consultaEnCola: boolean;
  avisadoEn: string | null;
  horas: number;
  atascado: boolean;
}

/** Contingencia: documentos sin respuesta final del SII (docs/procedimientos.md). */
export function EnviosPendientes() {
  const { emisor } = useEmisor();
  const { tiene } = useSesion();
  const lista = useCarga(
    () => get<EnvioPendiente[]>(`/envios-sii/pendientes?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  useIntervalo(lista.recargar, 30_000, true);

  const actuar = async (p: EnvioPendiente) => {
    setError(null);
    setOcupado(p.dteId);
    try {
      if (p.envioEstado === 'enviado' && p.trackId && p.envioId) {
        await post(`/envios-sii/${p.envioId}/consultar-estado`);
      } else {
        await post(`/dtes/${p.dteId}/reenviar-sii`);
      }
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const pendientes = lista.datos ?? [];
  const viejos = pendientes.filter((p) => p.horas >= 24).length;
  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Envíos pendientes al SII</h1>
        <button onClick={lista.recargar}>Actualizar</button>
      </div>
      <p className="tenue">
        Documentos emitidos que el SII todavía no acepta ni rechaza. Emitir nunca espera al SII: si
        no hay internet o el SII no responde, el sistema reintenta solo y, si agota los reintentos,
        los vuelve a encolar cada 30 minutos durante 7 días. Si alguno pasa 24 horas sin respuesta,
        llega un aviso por correo.
      </p>
      <Aviso>{error ?? lista.error}</Aviso>
      {viejos > 0 && (
        <Aviso tipo="alerta">
          {viejos === 1 ? 'Un documento lleva' : `${viejos} documentos llevan`} más de 24 horas sin
          respuesta del SII. Revise la conexión y el estado del SII, y reenvíelos.
        </Aviso>
      )}
      {lista.cargando && !lista.datos && <Cargando />}
      {lista.datos && pendientes.length === 0 && (
        <Aviso tipo="info">
          No hay documentos pendientes: todo lo emitido tiene respuesta del SII.
        </Aviso>
      )}
      {pendientes.length > 0 && (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Documento</th>
                <th>Receptor</th>
                <th>Total</th>
                <th>Estado</th>
                <th>Hace</th>
                <th>Intentos</th>
                <th>Último error</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pendientes.map((p) => (
                <tr key={p.dteId}>
                  <td>
                    <Link to={`/documentos/${p.dteId}`}>
                      {nombreTipo(p.tipoDte)} {p.folio}
                    </Link>
                    <div className="tenue">{fecha(p.fechaEmision)}</div>
                  </td>
                  <td>{p.receptor ?? '—'}</td>
                  <td>{pesos(p.montoTotal)}</td>
                  <td>
                    <Estado estado={p.estado} />
                    <div className="tenue">
                      {p.envioEnCola || p.consultaEnCola
                        ? 'En cola'
                        : p.atascado
                          ? 'Sin trabajo en la cola'
                          : ''}
                      {p.trackId && ` · TrackID ${p.trackId}`}
                    </div>
                  </td>
                  <td className={p.horas >= 24 ? 'error' : ''}>
                    {p.horas < 1 ? 'menos de 1 h' : `${p.horas} h`}
                    {p.avisadoEn && <div className="tenue">avisado {fechaHora(p.avisadoEn)}</div>}
                  </td>
                  <td>{p.intentos}</td>
                  <td className="tenue">{p.ultimoError?.slice(0, 160) ?? '—'}</td>
                  <td>
                    {tiene('ventas:sensible') && (
                      <button disabled={ocupado === p.dteId} onClick={() => void actuar(p)}>
                        {p.envioEstado === 'enviado' && p.trackId
                          ? 'Consultar estado'
                          : 'Reenviar al SII'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
