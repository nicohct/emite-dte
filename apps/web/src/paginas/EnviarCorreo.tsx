import { useEffect, useState } from 'react';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Cargando, Modal } from '../componentes';
import { TIPO_CORTO } from '../formato';
import type { DteListado, Empresa } from '../tipos';

const ORIGEN_CORREO: Record<string, string> = {
  manual: 'manual',
  csv: 'CSV',
  importacion: 'historial',
  sii: 'SII',
  documento: 'documento',
};

/** Se puede reenviar por correo un documento propio que el SII aceptó. */
export function enviable(d: Pick<DteListado, 'origen' | 'estado'>): boolean {
  return d.origen === 'propio' && (d.estado === 'aceptado' || d.estado === 'aceptado_reparos');
}

const separar = (texto: string) =>
  texto
    .split(/[,;\s]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

/**
 * Envío manual de un documento: los correos DTE del cliente (los activos marcados) y otros a mano.
 * Sirve para reenviar rápido si el cliente cambió de casilla o no recibió el documento.
 */
export function EnviarCorreo({
  dte,
  alCerrar,
  ruta = `/dtes/${dte.id}/enviar-correo`,
  titulo = `Enviar ${TIPO_CORTO[dte.tipoDte ?? 0] ?? dte.tipoDte} N° ${dte.folio} por correo`,
  descripcion = `Se envían el XML (sobre para el cliente, el documento válido ante el SII) y el PDF a ${dte.receptorSnapshot.razonSocial}.`,
}: {
  dte: Pick<DteListado, 'id' | 'receptorId' | 'receptorSnapshot'> &
    Partial<Pick<DteListado, 'tipoDte' | 'folio'>>;
  alCerrar: (encolado: boolean) => void;
  /** Ruta de la API que encola el envío (por omisión, la del DTE). */
  ruta?: string;
  titulo?: string;
  descripcion?: string;
}) {
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [cargando, setCargando] = useState(!!dte.receptorId);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [otros, setOtros] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!dte.receptorId) {
      setOtros(dte.receptorSnapshot.correo ?? '');
      return;
    }
    get<Empresa>(`/empresas/${dte.receptorId}`)
      .then((e) => {
        setEmpresa(e);
        const activos = e.correosDte.filter((c) => c.activo).map((c) => c.email);
        setMarcados(new Set(activos));
        if (activos.length === 0) setOtros(dte.receptorSnapshot.correo ?? '');
      })
      .catch((e: unknown) => setError(mensajeDeError(e)))
      .finally(() => setCargando(false));
  }, [dte.id]);

  const para = [...new Set([...marcados, ...separar(otros)])];
  const alternar = (email: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(email)) n.delete(email);
      else n.add(email);
      return n;
    });

  const enviar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await post(ruta, { para });
      alCerrar(true);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <Modal titulo={titulo} alCerrar={() => alCerrar(false)} ancho={560}>
      <div className="pila">
        <p className="tenue">{descripcion}</p>
        {cargando && <Cargando texto="Cargando los correos del cliente…" />}
        {empresa && empresa.correosDte.length > 0 && (
          <div className="pila">
            {empresa.correosDte.map((c) => (
              <label key={c.id}>
                <input
                  type="checkbox"
                  checked={marcados.has(c.email)}
                  onChange={() => alternar(c.email)}
                />{' '}
                {c.email} <span className="insignia">{ORIGEN_CORREO[c.origen] ?? c.origen}</span>
                {!c.activo && (
                  <>
                    {' '}
                    <span className="insignia amarillo">desactivado</span>
                  </>
                )}
              </label>
            ))}
          </div>
        )}
        {empresa && empresa.correosDte.length === 0 && (
          <Aviso tipo="alerta">
            El cliente no tiene correos DTE en el catálogo: escriba uno abajo o agréguelo en su
            ficha.
          </Aviso>
        )}
        <label className="campo">
          <span>Otros correos</span>
          <input
            value={otros}
            onChange={(e) => setOtros(e.target.value)}
            placeholder="dte@cliente.cl, otra@cliente.cl"
          />
          <small className="tenue">
            Sólo para este envío; para que queden, agréguelos en la ficha del cliente.
          </small>
        </label>
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button
            className="primario"
            disabled={ocupado || cargando || para.length === 0}
            onClick={() => void enviar()}
          >
            {ocupado
              ? 'Encolando…'
              : `Enviar a ${para.length} correo${para.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Reenvío de varios documentos a la vez: cada uno a los correos DTE activos de su cliente. */
export function EnviarVarios({
  dtes,
  alCerrar,
}: {
  dtes: DteListado[];
  alCerrar: (enviados: number) => void;
}) {
  const [resultado, setResultado] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [listo, setListo] = useState(false);

  const enviar = async () => {
    setOcupado(true);
    for (const d of dtes) {
      try {
        // Sin destinatarios: la API usa los correos DTE activos del cliente.
        await post(`/dtes/${d.id}/enviar-correo`, {});
        setResultado((r) => ({ ...r, [d.id]: 'encolado' }));
      } catch (e) {
        setResultado((r) => ({ ...r, [d.id]: mensajeDeError(e) }));
      }
    }
    setOcupado(false);
    setListo(true);
  };

  const encolados = Object.values(resultado).filter((r) => r === 'encolado').length;
  return (
    <Modal
      titulo={`Enviar ${dtes.length} documentos por correo`}
      alCerrar={() => alCerrar(encolados)}
      ancho={620}
    >
      <div className="pila">
        <p className="tenue">
          Cada documento se envía (XML y PDF) a los correos DTE activos de su cliente, los que tiene
          hoy en el catálogo.
        </p>
        <ul>
          {dtes.map((d) => (
            <li key={d.id}>
              {TIPO_CORTO[d.tipoDte] ?? d.tipoDte} N° {d.folio} · {d.receptorSnapshot.razonSocial}
              {resultado[d.id] && (
                <span className={resultado[d.id] === 'encolado' ? 'tenue' : 'error'}>
                  {' '}
                  — {resultado[d.id]}
                </span>
              )}
            </li>
          ))}
        </ul>
        {listo && (
          <Aviso tipo={encolados === dtes.length ? 'ok' : 'alerta'}>
            {encolados} de {dtes.length} encolados. El envío ocurre en segundos; el resultado queda
            en el historial de cada documento.
          </Aviso>
        )}
        <div className="acciones">
          {!listo ? (
            <button className="primario" disabled={ocupado} onClick={() => void enviar()}>
              {ocupado ? 'Encolando…' : 'Enviar'}
            </button>
          ) : (
            <button onClick={() => alCerrar(encolados)}>Cerrar</button>
          )}
        </div>
      </div>
    </Modal>
  );
}
