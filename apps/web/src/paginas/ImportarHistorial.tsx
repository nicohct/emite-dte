import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { base64DesdeArchivo, mensajeDeError, post } from '../api';
import { Aviso } from '../componentes';
import { TIPO_CORTO, fecha, pesos, rut } from '../formato';
import { useEmisor } from '../hooks';
import type { DocumentoImportado, ResultadoImportacionDte } from '../tipos';

/** Un documento del historial, juntando las copias que trajeron los distintos archivos. */
interface Fila {
  clave: string;
  doc: DocumentoImportado;
  archivos: string[];
  notas: string[];
}

const PRIORIDAD = { importado: 0, ya_importado: 1, error: 2 } as const;

const RESULTADO: Record<
  DocumentoImportado['resultado'],
  { simulado: string; real: string; clase: string }
> = {
  importado: { simulado: 'Se importará', real: 'Importado', clase: 'verde' },
  ya_importado: { simulado: 'Ya importado', real: 'Ya importado', clase: 'gris' },
  error: { simulado: 'Con error', real: 'Con error', clase: 'rojo' },
};

/**
 * Sobres y ZIP primero: un «firmado» suelto reformateado no conserva la firma, y llegando después del
 * sobre queda como «ya importado» en vez de error.
 */
async function ordenar(archivos: File[]): Promise<File[]> {
  const peso = await Promise.all(
    archivos.map(async (f) => {
      const inicio = new TextDecoder('latin1').decode(await f.slice(0, 2048).arrayBuffer());
      return inicio.startsWith('PK') || inicio.includes('<EnvioDTE') ? 0 : 1;
    }),
  );
  return archivos
    .map((f, i) => ({ f, p: peso[i]! }))
    .sort((a, b) => a.p - b.p)
    .map((x) => x.f);
}

/**
 * Clientes y productos sin repetir: en una revisión cada archivo se simula por separado y un
 * cliente nuevo aparece como «nuevo» en cada archivo donde está.
 */
function contarCatalogo(resultados: ResultadoImportacionDte[]) {
  const empresas = new Map<string, string>();
  const creados = new Set<string>();
  const actualizados = new Set<string>();
  for (const doc of resultados.flatMap((r) => r.documentos)) {
    // Por RUT gana «creada», luego «actualizada».
    const accion = doc.catalogo.empresa;
    const previa = doc.receptor ? empresas.get(doc.receptor.rut) : undefined;
    if (
      doc.receptor &&
      accion &&
      previa !== 'creada' &&
      (previa !== 'actualizada' || accion === 'creada')
    ) {
      empresas.set(doc.receptor.rut, accion);
    }
    doc.catalogo.productosCreados.forEach((c) => creados.add(c));
    doc.catalogo.productosActualizados.forEach((c) => actualizados.add(c));
  }
  const empresasCon = (a: string) => [...empresas.values()].filter((v) => v === a).length;
  return {
    empresasCreadas: empresasCon('creada'),
    empresasActualizadas: empresasCon('actualizada'),
    productosCreados: creados.size,
    productosActualizados: [...actualizados].filter((c) => !creados.has(c)).length,
  };
}

/** Junta por documento (ambiente, tipo y folio): un documento llega en hasta tres archivos. */
function agrupar(resultados: ResultadoImportacionDte[]): Fila[] {
  const filas = new Map<string, Fila>();
  for (const r of resultados) {
    for (const doc of r.documentos) {
      const clave =
        doc.tipoDte !== null && doc.folio !== null
          ? `${doc.ambiente}|${doc.tipoDte}|${doc.folio}`
          : `archivo|${doc.archivo}`;
      const fila = filas.get(clave);
      if (!fila) {
        filas.set(clave, { clave, doc, archivos: [doc.archivo], notas: [...doc.advertencias] });
        continue;
      }
      fila.archivos.push(doc.archivo);
      const mejor = PRIORIDAD[doc.resultado] < PRIORIDAD[fila.doc.resultado];
      const descartado = mejor ? fila.doc : doc;
      if (mejor) fila.doc = { ...doc, sobreAgregado: doc.sobreAgregado || fila.doc.sobreAgregado };
      else if (doc.sobreAgregado) fila.doc = { ...fila.doc, sobreAgregado: true };
      fila.notas.push(...doc.advertencias);
      if (descartado.resultado === 'error') {
        fila.notas.push(`${descartado.archivo} no se usa: ${descartado.errores[0] ?? 'con error'}`);
      }
    }
  }
  return [...filas.values()].sort(
    (a, b) =>
      (a.doc.tipoDte ?? 0) - (b.doc.tipoDte ?? 0) || (a.doc.folio ?? 0) - (b.doc.folio ?? 0),
  );
}

export function ImportarHistorial() {
  const { emisor } = useEmisor();
  const entrada = useRef<HTMLInputElement>(null);
  const [archivos, setArchivos] = useState<File[]>([]);
  const [crearProductos, setCrearProductos] = useState(false);
  const [resultados, setResultados] = useState<ResultadoImportacionDte[]>([]);
  const [simulado, setSimulado] = useState<boolean | null>(null);
  const [avance, setAvance] = useState<{ hecho: number; total: number; archivo: string } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const filas = useMemo(() => agrupar(resultados), [resultados]);
  const erroresArchivo = resultados.flatMap((r) => r.errores);
  const cuenta = (resultado: DocumentoImportado['resultado']) =>
    filas.filter((f) => f.doc.resultado === resultado).length;
  const catalogo = useMemo(() => contarCatalogo(resultados), [resultados]);

  // Archivo por archivo: el historial puede ser largo; así ninguna petición choca con el límite
  // del cuerpo y se ve el avance.
  const procesar = async (simular: boolean) => {
    setError(null);
    setResultados([]);
    setSimulado(simular);
    const orden = await ordenar(archivos);
    const acumulado: ResultadoImportacionDte[] = [];
    try {
      for (const [i, archivo] of orden.entries()) {
        setAvance({ hecho: i, total: orden.length, archivo: archivo.name });
        const r = await post<ResultadoImportacionDte>('/dtes/importar', {
          emisorId: emisor.id,
          nombre: archivo.name,
          contenidoBase64: await base64DesdeArchivo(archivo),
          simular,
          crearProductos,
        });
        acumulado.push(r);
        setResultados([...acumulado]);
      }
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setAvance(null);
    }
  };

  const revisado = simulado === true && !avance && resultados.length === archivos.length;

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Importar historial</h1>
      </div>
      <p className="tenue">
        Documentos emitidos en otro sistema (facturas, guías y notas). Cada uno se verifica (RUT del
        emisor, firma y timbre) y queda como <strong>importado</strong>: se consulta, se imprime y
        se puede referenciar en una nota de crédito, pero nunca se envía al SII, no usa folios de
        este sistema y no se manda por correo. Importar dos veces el mismo documento no lo duplica.
      </p>
      <Aviso tipo="info">
        Algunos sistemas exportan tres XML por documento. Suba los sobres («para enviar») o un ZIP
        con todo: el «firmado» suelto viene reformateado y su firma ya no valida, así que sólo sirve
        si su sobre también está.{' '}
        {emisor.ambiente === 'produccion'
          ? 'Este emisor está en producción.'
          : 'Este emisor está en certificación: los documentos de producción sólo se aceptan en desarrollo.'}
      </Aviso>

      <section className="tarjeta pila">
        <input
          ref={entrada}
          type="file"
          multiple
          accept=".xml,.zip,application/xml,text/xml,application/zip"
          onChange={(e) => {
            setArchivos([...(e.target.files ?? [])]);
            setResultados([]);
            setSimulado(null);
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={crearProductos}
            onChange={(e) => {
              setCrearProductos(e.target.checked);
              setSimulado(null);
            }}
          />{' '}
          Crear productos desde las líneas (sin código en el XML, el código sale del nombre)
        </label>
        <div className="acciones">
          <button disabled={archivos.length === 0 || !!avance} onClick={() => void procesar(true)}>
            Revisar {archivos.length > 0 ? `${archivos.length} archivo(s)` : ''}
          </button>
          <button
            className="primario"
            disabled={!revisado || cuenta('importado') === 0}
            onClick={() => void procesar(false)}
          >
            Importar
          </button>
        </div>
        {avance && (
          <div className="tenue">
            Procesando {avance.hecho + 1} de {avance.total}: {avance.archivo}
          </div>
        )}
        <Aviso>{error}</Aviso>
      </section>

      {resultados.length > 0 && (
        <Aviso tipo={cuenta('error') + erroresArchivo.length > 0 ? 'alerta' : 'ok'}>
          {simulado ? 'Revisión' : 'Importación'}: {filas.length} documento(s) ·{' '}
          {cuenta('importado')} {simulado ? 'por importar' : 'importados'} ·{' '}
          {cuenta('ya_importado')} ya importados · {cuenta('error')} con error
          {erroresArchivo.length > 0 && ` · ${erroresArchivo.length} archivo(s) ilegibles`}.
          Clientes: {catalogo.empresasCreadas} nuevos, {catalogo.empresasActualizadas} actualizados
          {crearProductos &&
            `. Productos: ${catalogo.productosCreados} nuevos, ${catalogo.productosActualizados} con precio nuevo`}
          .
          {simulado && cuenta('importado') > 0 && <div>Si está conforme, presione «Importar».</div>}
        </Aviso>
      )}

      {erroresArchivo.length > 0 && (
        <section className="tarjeta">
          <h2>Archivos no leídos</h2>
          <ul>
            {erroresArchivo.map((e) => (
              <li key={e.archivo}>
                <span className="mono">{e.archivo}</span>: {e.mensaje}
              </li>
            ))}
          </ul>
        </section>
      )}

      {filas.length > 0 && (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Documento</th>
                <th className="num">Folio</th>
                <th>Fecha</th>
                <th>Receptor</th>
                <th className="num">Total</th>
                <th>Resultado</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(({ clave, doc, archivos: deArchivos, notas }) => (
                <tr key={clave}>
                  <td>
                    {doc.tipoDte ? (TIPO_CORTO[doc.tipoDte] ?? doc.tipoDte) : '—'}
                    {doc.ambiente === 'produccion' && emisor.ambiente !== 'produccion' && (
                      <div>
                        <span className="insignia amarillo">producción</span>
                      </div>
                    )}
                  </td>
                  <td className="num mono">
                    {doc.dteId && !simulado ? (
                      <Link to={`/documentos/${doc.dteId}`}>{doc.folio}</Link>
                    ) : (
                      (doc.folio ?? '—')
                    )}
                  </td>
                  <td className="sin-corte">{doc.fechaEmision ? fecha(doc.fechaEmision) : '—'}</td>
                  <td>
                    {doc.receptor?.razonSocial}
                    <div className="tenue">{rut(doc.receptor?.rut)}</div>
                  </td>
                  <td className="num">{doc.montoTotal === null ? '—' : pesos(doc.montoTotal)}</td>
                  <td>
                    <span className={`insignia ${RESULTADO[doc.resultado].clase}`}>
                      {RESULTADO[doc.resultado][simulado ? 'simulado' : 'real']}
                    </span>
                    {doc.sobreAgregado && <div className="tenue">+ sobre</div>}
                  </td>
                  <td>
                    {doc.errores.length > 0 && (
                      <ul className="error">
                        {doc.errores.map((e) => (
                          <li key={e}>{e}</li>
                        ))}
                      </ul>
                    )}
                    {notas.length > 0 && (
                      <ul className="tenue">
                        {[...new Set(notas)].map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </ul>
                    )}
                    <div className="tenue mono">{deArchivos.join(', ')}</div>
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
