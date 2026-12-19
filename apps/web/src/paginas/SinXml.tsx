import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando } from '../componentes';
import { TIPO_CORTO, fecha, pesos, rut } from '../formato';
import { useCarga, useDiferido, useEmisor } from '../hooks';
import type { DteSinXml, Pagina, ResultadoImportacionSinXml } from '../tipos';

/** El CSV del RCV viene en UTF-8; si no lo es, se lee como latin1 (tildes intactas en ambos). */
async function leerTexto(f: File): Promise<string> {
  const bytes = await f.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('iso-8859-1').decode(bytes);
  }
}

/**
 * Importación del detalle de ventas del RCV (ADR-020): documentos que el SII registra pero cuyo
 * XML no existe, como los de un sistema anterior que no los entrega. Primero se revisa, después
 * se importa.
 */
export function ImportarSinXml() {
  const { emisor } = useEmisor();
  const [archivos, setArchivos] = useState<File[]>([]);
  const [etiqueta, setEtiqueta] = useState('');
  const [resultado, setResultado] = useState<ResultadoImportacionSinXml | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (simular: boolean) => {
    setOcupado(true);
    setError(null);
    try {
      const cuerpo = {
        emisorId: emisor.id,
        etiqueta: etiqueta.trim(),
        simular,
        archivos: await Promise.all(
          archivos.map(async (f) => ({ nombre: f.name, contenido: await leerTexto(f) })),
        ),
      };
      setResultado(await post<ResultadoImportacionSinXml>('/dtes-sin-xml/importar', cuerpo));
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const errores = resultado?.archivos.flatMap((a) =>
    a.errores.map((e) => `${a.nombre}, línea ${e.linea}: ${e.motivo}`),
  );

  return (
    <section className="tarjeta pila">
      <h2>Registro de ventas del SII (documentos sin XML)</h2>
      <p className="tenue">
        Para lo emitido en un sistema que no dejó los XML: en sii.cl, Registro de Compras y Ventas,
        pestaña Venta, «Descargar Detalles» de cada mes. Las facturas y notas quedan con los datos
        que informa el SII (folio, fecha, cliente y montos), marcadas como <strong>sin XML</strong>:
        sin PDF ni timbre, no se envían ni se reenvían, y no se mezclan con los documentos
        verificados. Los folios que ya tienen XML no se tocan. Si después aparece el XML de uno, lo
        reemplaza.
      </p>
      <div className="fila arriba">
        <Campo etiqueta="Archivos CSV del RCV (ventas)" ancho="medio">
          <input
            type="file"
            accept=".csv,text/csv"
            multiple
            onChange={(e) => {
              setArchivos([...(e.target.files ?? [])]);
              setResultado(null);
            }}
          />
        </Campo>
        <Campo etiqueta="Sistema que los emitió (se muestra junto a cada uno)" ancho="medio">
          <input
            value={etiqueta}
            maxLength={40}
            placeholder="Sistema anterior"
            onChange={(e) => {
              setEtiqueta(e.target.value);
              setResultado(null);
            }}
          />
        </Campo>
      </div>
      <div className="acciones">
        <button
          disabled={!archivos.length || !etiqueta.trim() || ocupado}
          onClick={() => void enviar(true)}
        >
          Revisar
        </button>
        <button
          className="primario"
          disabled={!resultado?.simulado || resultado.nuevos === 0 || ocupado}
          onClick={() => void enviar(false)}
        >
          Importar {resultado?.simulado && resultado.nuevos ? resultado.nuevos : ''}
        </button>
      </div>
      {ocupado && <Cargando texto="Leyendo los archivos…" />}
      <Aviso>{error}</Aviso>
      {resultado && (
        <div className="pila">
          <Aviso tipo={resultado.simulado ? 'info' : 'ok'}>
            {resultado.simulado ? 'Revisión (no se guardó nada): ' : 'Importado: '}
            {resultado.nuevos} {resultado.simulado ? 'por importar' : 'nuevos'} ·{' '}
            {resultado.yaConXml} ya tienen XML · {resultado.yaSinXml} ya estaban sin XML
            {resultado.duplicados ? ` · ${resultado.duplicados} repetidos entre archivos` : ''}.
          </Aviso>
          {Object.keys(resultado.porTipo).length > 0 && (
            <ul>
              {Object.entries(resultado.porTipo).map(([tipo, t]) => (
                <li key={tipo}>
                  {TIPO_CORTO[Number(tipo)] ?? `Tipo ${tipo}`}: {t.nuevos} (folios {t.desde}–
                  {t.hasta})
                </li>
              ))}
            </ul>
          )}
          <ul className="tenue">
            {resultado.archivos.map((a) => (
              <li key={a.nombre}>
                {a.nombre}: {a.documentos} documentos
                {a.omitidas ? `, ${a.omitidas} filas omitidas (boletas o resúmenes)` : ''}
              </li>
            ))}
          </ul>
          {errores && errores.length > 0 && (
            <Aviso tipo="alerta">
              {errores.length} fila(s) con error, no se importan: {errores.slice(0, 10).join(' · ')}
            </Aviso>
          )}
          {resultado.avisos.length > 0 && (
            <Aviso tipo="alerta">{resultado.avisos.join(' · ')}</Aviso>
          )}
          {!resultado.simulado && (
            <p>
              <Link to="/documentos/sin-xml">Ver los documentos sin XML</Link>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Listado de los documentos sin XML del emisor. */
export function DocumentosSinXml() {
  const { emisor } = useEmisor();
  const [q, setQ] = useState('');
  const qDiferida = useDiferido(q);
  const [cursor, setCursor] = useState<string | undefined>();
  const datos = useCarga(() => {
    const p = new URLSearchParams({ emisorId: emisor.id, limit: '100' });
    if (qDiferida.trim()) p.set('q', qDiferida.trim());
    if (cursor) p.set('cursor', cursor);
    return get<Pagina<DteSinXml>>(`/dtes-sin-xml?${p.toString()}`);
  }, [emisor.id, qDiferida, cursor]);

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Documentos sin XML</h1>
        <Link to="/documentos" className="boton">
          Volver a documentos
        </Link>
      </div>
      <p className="tenue">
        Emitidos en un sistema que no dejó los XML. Los datos son los que informa el registro de
        ventas del SII; no hay PDF ni timbre que mostrar.
      </p>
      <div className="filtros">
        <input
          type="search"
          placeholder="Cliente, RUT o folio…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setCursor(undefined);
          }}
        />
      </div>
      <Aviso>{datos.error}</Aviso>
      {datos.cargando && !datos.datos && <Cargando />}
      {datos.datos?.data.length === 0 && <Aviso tipo="info">No hay documentos sin XML.</Aviso>}
      {datos.datos && datos.datos.data.length > 0 && (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Documento</th>
                <th>Fecha</th>
                <th>Cliente</th>
                <th className="num">Neto</th>
                <th className="num">IVA</th>
                <th className="num">Total</th>
                <th>Origen</th>
              </tr>
            </thead>
            <tbody>
              {datos.datos.data.map((d) => (
                <tr key={d.id}>
                  <td className="mono sin-corte">
                    {TIPO_CORTO[d.tipoDte] ?? d.tipoDte} {d.folio}
                  </td>
                  <td className="sin-corte">{fecha(d.fechaEmision)}</td>
                  <td>
                    {d.receptorRazonSocial}
                    <br />
                    <span className="tenue mono">{rut(d.receptorRut)}</span>
                  </td>
                  <td className="num">{pesos(d.montoNeto + d.montoExento)}</td>
                  <td className="num">{pesos(d.iva)}</td>
                  <td className="num">{pesos(d.montoTotal)}</td>
                  <td>
                    <span className="insignia amarillo" title={`Datos del ${d.fuente} del SII`}>
                      Sin XML ({d.etiqueta})
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {datos.datos?.next_cursor && (
        <div className="acciones">
          <button onClick={() => setCursor(datos.datos!.next_cursor!)}>Siguientes</button>
        </div>
      )}
    </div>
  );
}
