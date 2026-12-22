import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, archivo, entregar, get, mensajeDeError, patch, post, texto } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { nombreTipo } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import { LogoInvalido, prepararLogo } from '../logo';
import type {
  BasePlantilla,
  BloqueTexto,
  BordePlantilla,
  LineasInteriores,
  Plantilla,
  PlantillaConfig,
  PlantillasEmisor,
} from '../tipos';
import { useConfirmar } from '../ui/confirmacion';

/** Ancho de una hoja carta u oficio (8,5 in) y alto de cada una, en px CSS (96 por pulgada). */
const HOJA = { ancho: 816, alto: { carta: 1056, oficio: 1248 } } as const;

const BASES: Record<BasePlantilla, { nombre: string; descripcion: string }> = {
  clasica: { nombre: 'Clásica', descripcion: 'Ordenada, para uso general' },
  compacta: {
    nombre: 'Compacta',
    descripcion: 'Letra y márgenes menores: el doble de líneas por hoja',
  },
  destacada: {
    nombre: 'Destacada',
    descripcion: 'Banda de color con el logo y total destacado',
  },
};

/** Las cotizaciones no son DTE: la API las identifica con el tipo 0. */
const COTIZACION = 0;
/** Las órdenes de compra, con el código del SII para la OC (ADR-026). */
const ORDEN_COMPRA = 801;

/** Tipos de documento a los que se puede asignar una plantilla propia. */
const TIPOS = [33, 34, 52, 56, 61, COTIZACION, ORDEN_COMPRA];

/** Valor de `?documento=` para la vista previa. */
const DOCUMENTO: Record<number, string> = {
  [COTIZACION]: 'cotizacion',
  [ORDEN_COMPRA]: 'orden_compra',
};

/** Rótulos cortos del selector de la vista previa. */
const TIPO_BOTON: Record<number, string> = {
  33: 'Factura',
  34: 'Exenta',
  52: 'Guía',
  56: 'N. débito',
  61: 'N. crédito',
  [COTIZACION]: 'Cotización',
  [ORDEN_COMPRA]: 'Orden de compra',
};

function etiquetaTipo(tipo: number): string {
  if (tipo === COTIZACION) return 'Cotización';
  if (tipo === ORDEN_COMPRA) return 'Orden de compra';
  return nombreTipo(tipo);
}

const LINEAS: Record<LineasInteriores, string> = {
  horizontales: 'Líneas entre filas',
  verticales: 'Líneas entre columnas',
  todos: 'Cuadrícula',
  ninguno: 'Sin líneas',
};

const CONTORNOS: Record<BordePlantilla, string> = {
  ninguno: 'Sin contorno',
  fino: 'Fino',
  grueso: 'Grueso (color principal)',
  redondeado: 'Redondeado',
};

/**
 * Plantillas del PDF (ADR-021): varias por emisor, una predeterminada y una por tipo de documento
 * si se quiere. El editor cambia todo menos los bloques del SII; al guardar, la API mide cuántas
 * líneas de detalle caben en una hoja (el SII exige que el documento quepa en una).
 */
export function Plantillas() {
  const confirmar = useConfirmar();
  const { emisor } = useEmisor();
  const admin = useSesion().tiene('configuracion:modificar');
  const lista = useCarga(
    () => get<PlantillasEmisor>(`/emisores/${emisor.id}/plantillas`),
    [emisor.id],
  );
  const [elegidaId, setElegidaId] = useState<string | null>(null);
  // Documento de la vista previa; null: el primero que usa la plantilla elegida.
  const [tipoPrevia, setTipoPrevia] = useState<number | null>(null);
  const [modal, setModal] = useState<'nueva' | 'renombrar' | 'asignar' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const datos = lista.datos;
  const elegida =
    datos?.plantillas.find((p) => p.id === elegidaId) ??
    datos?.plantillas.find((p) => p.id === datos.predeterminadaId);

  if (!datos || !elegida) return lista.error ? <Aviso>{lista.error}</Aviso> : <Cargando />;

  /** Tipos (0: cotización) que se imprimen con la plantilla. */
  const usan = (id: string) =>
    TIPOS.filter((t) => (datos.porTipo[String(t)] ?? datos.predeterminadaId) === id);

  const usos = (id: string) => [
    ...(id === datos.predeterminadaId ? ['predeterminada'] : []),
    ...Object.entries(datos.porTipo)
      .filter(([, v]) => v === id)
      .map(([t]) => etiquetaTipo(Number(t))),
  ];

  const eliminar = async () => {
    if (
      !(await confirmar({
        titulo: `¿Eliminar la plantilla «${elegida.nombre}»?`,
        confirmar: 'Eliminar',
        peligro: true,
      }))
    )
      return;
    setError(null);
    try {
      await api('DELETE', `/plantillas/${elegida.id}`);
      setElegidaId(null);
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  const hacerPredeterminada = async () => {
    setError(null);
    try {
      await api('PUT', `/emisores/${emisor.id}/plantillas/asignacion`, {
        predeterminadaId: elegida.id,
        porTipo: datos.porTipo,
      });
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="pila">
      <div className="titulo">
        <h1>Plantillas del PDF</h1>
        <div className="acciones" hidden={!admin}>
          <button onClick={() => setModal('asignar')}>Asignar por tipo</button>
          <button className="primario" onClick={() => setModal('nueva')}>
            + Nueva plantilla
          </button>
        </div>
      </div>
      <div className="barra-plantillas">
        {datos.plantillas.map((p) => (
          <button
            key={p.id}
            className={`ficha-plantilla ${p.id === elegida.id ? 'activa' : ''}`}
            onClick={() => {
              setElegidaId(p.id);
              setTipoPrevia(null);
            }}
          >
            <strong>{p.nombre}</strong>
            <span className="tenue">{BASES[p.config.base].nombre}</span>
            <Capacidad c={p.capacidad} />
            {usos(p.id).length > 0 && (
              <span className="insignia azul">{usos(p.id).join(', ')}</span>
            )}
          </button>
        ))}
      </div>
      {admin && (
        <div className="acciones izquierda">
          <button onClick={() => setModal('renombrar')}>Renombrar</button>
          <button
            disabled={elegida.id === datos.predeterminadaId}
            onClick={() => void hacerPredeterminada()}
          >
            Usar como predeterminada
          </button>
          <button
            disabled={elegida.id === datos.predeterminadaId}
            title={
              elegida.id === datos.predeterminadaId
                ? 'Elija otra como predeterminada antes de eliminarla'
                : undefined
            }
            onClick={() => void eliminar()}
          >
            Eliminar
          </button>
        </div>
      )}
      <Aviso>{error}</Aviso>

      <Editor
        key={elegida.id + elegida.updatedAt}
        plantilla={elegida}
        emisorId={emisor.id}
        admin={admin}
        alGuardar={lista.recargar}
        tipo={tipoPrevia ?? usan(elegida.id)[0] ?? 33}
        alCambiarTipo={setTipoPrevia}
        tiposQueLaUsan={usan(elegida.id)}
      />

      {modal === 'nueva' && (
        <NuevaPlantilla
          emisorId={emisor.id}
          plantillas={datos.plantillas}
          desde={elegida}
          alCerrar={() => setModal(null)}
          alCrear={(p) => {
            setModal(null);
            setElegidaId(p.id);
            lista.recargar();
          }}
        />
      )}
      {modal === 'renombrar' && (
        <Renombrar
          plantilla={elegida}
          alCerrar={() => setModal(null)}
          alGuardar={() => {
            setModal(null);
            lista.recargar();
          }}
        />
      )}
      {modal === 'asignar' && (
        <Asignar
          emisorId={emisor.id}
          datos={datos}
          alCerrar={() => setModal(null)}
          alGuardar={() => {
            setModal(null);
            lista.recargar();
          }}
        />
      )}
    </div>
  );
}

function Capacidad({ c }: { c: Plantilla['capacidad'] }) {
  if (!c) return <span className="insignia amarillo">Sin medir</span>;
  return (
    <span className="insignia verde" title="Líneas de detalle que caben en una hoja">
      {c.carta} líneas carta · {c.oficio} oficio
    </span>
  );
}

// --- Editor -------------------------------------------------------------------------------------

type Secciones = Exclude<keyof PlantillaConfig, 'base'>;

function Editor({
  plantilla,
  emisorId,
  admin,
  alGuardar,
  tipo,
  alCambiarTipo,
  tiposQueLaUsan,
}: {
  plantilla: Plantilla;
  emisorId: string;
  admin: boolean;
  alGuardar: () => void;
  /** Documento con que se muestra la vista previa (0: cotización). */
  tipo: number;
  alCambiarTipo: (t: number) => void;
  tiposQueLaUsan: number[];
}) {
  const [c, setC] = useState<PlantillaConfig>(plantilla.config);
  const [html, setHtml] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorLogo, setErrorLogo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  // Si todos los documentos la usan (predeterminada sin asignaciones), no se marca ninguno.
  const marcados = tiposQueLaUsan.length === TIPOS.length ? [] : tiposQueLaUsan;
  const diferida = useDiferido(c, 400);
  const consulta = `?documento=${DOCUMENTO[tipo] ?? tipo}`;
  const sinGuardar = JSON.stringify(c) !== JSON.stringify(plantilla.config);

  /** Cambia un campo de una sección. */
  function fijar<S extends Secciones, K extends keyof PlantillaConfig[S]>(
    seccion: S,
    campo: K,
    valor: PlantillaConfig[S][K],
  ) {
    setC((x) => ({ ...x, [seccion]: { ...x[seccion], [campo]: valor } }));
  }

  useEffect(() => {
    let vigente = true;
    texto(`/emisores/${emisorId}/plantilla/vista-previa${consulta}`, limpiar(diferida))
      .then((h) => vigente && (setHtml(h), setError(null)))
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)));
    return () => {
      vigente = false;
    };
  }, [diferida, emisorId, consulta]);

  const guardar = async () => {
    setOcupado('Guardando y midiendo cuántas líneas caben (unos segundos)…');
    setError(null);
    try {
      await patch(`/plantillas/${plantilla.id}`, { config: limpiar(c) });
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const pdf = async () => {
    setOcupado('Generando el PDF…');
    try {
      entregar(
        await archivo(`/emisores/${emisorId}/plantilla/vista-previa.pdf${consulta}`, limpiar(c)),
        `vista-previa-${DOCUMENTO[tipo] ?? tipo}.pdf`,
        'abrir',
      );
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const subirLogo = async (f: File | undefined) => {
    if (!f) return;
    setErrorLogo(null);
    try {
      fijar('logo', 'dataUrl', await prepararLogo(f));
    } catch (e) {
      setErrorLogo(e instanceof LogoInvalido ? e.message : mensajeDeError(e));
    }
  };

  const { pagina, logo, encabezado, receptor, detalle, referencias, totales, textos, timbre } = c;

  return (
    <div className="editor-plantilla">
      <div className="pila">
        <fieldset className="secciones" disabled={!admin}>
          <Seccion titulo="Página" abierta>
            <div className="fila">
              <Opciones
                etiqueta="Papel"
                valor={pagina.papel}
                opciones={{ carta: 'Carta', oficio: 'Oficio' }}
                alCambiar={(v) => fijar('pagina', 'papel', v)}
              />
              <Numero
                etiqueta="Márgenes"
                unidad="mm"
                valor={pagina.margenMm}
                min={6}
                max={25}
                alCambiar={(v) => fijar('pagina', 'margenMm', v)}
              />
            </div>
            <div className="fila">
              <Opciones
                etiqueta="Tipografía"
                valor={pagina.fuente}
                opciones={{
                  sans: 'Sin serifa (Arial)',
                  serif: 'Con serifa (Georgia)',
                  condensada: 'Condensada',
                  mono: 'Monoespaciada',
                }}
                alCambiar={(v) => fijar('pagina', 'fuente', v)}
              />
              <Numero
                etiqueta="Letra base"
                unidad="pt"
                paso={0.5}
                valor={pagina.tamanoBase}
                min={7}
                max={12}
                alCambiar={(v) => fijar('pagina', 'tamanoBase', v)}
              />
            </div>
            <div className="fila">
              <Color
                etiqueta="Color principal"
                valor={pagina.colorPrimario}
                alCambiar={(v) => fijar('pagina', 'colorPrimario', v)}
              />
              <Color
                etiqueta="Texto"
                valor={pagina.colorTexto}
                alCambiar={(v) => fijar('pagina', 'colorTexto', v)}
              />
              <Color
                etiqueta="Fondos suaves"
                valor={pagina.colorSuave}
                alCambiar={(v) => fijar('pagina', 'colorSuave', v)}
              />
              <Color
                etiqueta="Líneas"
                valor={pagina.colorLineas}
                alCambiar={(v) => fijar('pagina', 'colorLineas', v)}
              />
            </div>
          </Seccion>

          <Seccion titulo="Logo">
            <p className="tenue">
              El SII lo pide arriba a la izquierda y de hasta 1/5 de la hoja: el mayor permitido
              aquí (110 × 40 mm) ocupa menos de la décima parte de una carta.
            </p>
            <Campo etiqueta="Imagen" ayuda="PNG, JPG, WebP o SVG; se reduce al tamaño de impresión">
              <div className="fila">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    void subirLogo(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {logo.dataUrl && (
                  <>
                    <img className="muestra-logo" src={logo.dataUrl} alt="Logo actual" />
                    <button className="enlace" onClick={() => fijar('logo', 'dataUrl', undefined)}>
                      Quitar
                    </button>
                  </>
                )}
              </div>
              <Aviso>{errorLogo}</Aviso>
            </Campo>
            <Opciones
              etiqueta="Posición"
              valor={logo.posicion}
              opciones={{
                arriba: 'Sobre el nombre',
                izquierda: 'A la izquierda del nombre',
                centro: 'Centrado sobre el nombre',
              }}
              alCambiar={(v) => fijar('logo', 'posicion', v)}
            />
            <div className="fila">
              <Numero
                etiqueta="Alto máximo"
                unidad="mm"
                valor={logo.altoMm}
                min={6}
                max={40}
                alCambiar={(v) => fijar('logo', 'altoMm', v)}
              />
              <Numero
                etiqueta="Ancho máximo"
                unidad="mm"
                valor={logo.anchoMaxMm}
                min={15}
                max={110}
                alCambiar={(v) => fijar('logo', 'anchoMaxMm', v)}
              />
            </div>
            <div className="fila">
              <Numero
                etiqueta="Espacio debajo"
                unidad="mm"
                valor={logo.margenAbajoMm}
                min={0}
                max={15}
                alCambiar={(v) => fijar('logo', 'margenAbajoMm', v)}
              />
              <Numero
                etiqueta="Espacio a la derecha"
                unidad="mm"
                valor={logo.margenDerechaMm}
                min={0}
                max={15}
                alCambiar={(v) => fijar('logo', 'margenDerechaMm', v)}
              />
            </div>
          </Seccion>

          <Seccion titulo="Encabezado del emisor">
            <Opciones
              etiqueta="Esquinas del recuadro del SII (RUT y folio)"
              valor={encabezado.esquinasRecuadro}
              opciones={{ redondeadas: 'Redondeadas', rectas: 'Rectas' }}
              alCambiar={(v) => fijar('encabezado', 'esquinasRecuadro', v)}
            />
            <div className="fila">
              <Numero
                etiqueta="Nombre"
                unidad="pt"
                paso={0.5}
                valor={encabezado.tamanoNombre}
                min={9}
                max={24}
                alCambiar={(v) => fijar('encabezado', 'tamanoNombre', v)}
              />
              <Numero
                etiqueta="Giro"
                unidad="pt"
                paso={0.5}
                valor={encabezado.tamanoGiro}
                min={6}
                max={14}
                alCambiar={(v) => fijar('encabezado', 'tamanoGiro', v)}
              />
              <Numero
                etiqueta="Datos"
                unidad="pt"
                paso={0.5}
                valor={encabezado.tamanoDatos}
                min={6}
                max={14}
                alCambiar={(v) => fijar('encabezado', 'tamanoDatos', v)}
              />
            </div>
            <Si
              etiqueta="Mostrar el giro"
              valor={encabezado.mostrarGiro}
              alCambiar={(v) => fijar('encabezado', 'mostrarGiro', v)}
            />
            <Si
              etiqueta="Mostrar la dirección"
              valor={encabezado.mostrarDireccion}
              alCambiar={(v) => fijar('encabezado', 'mostrarDireccion', v)}
            />
            <Si
              etiqueta="Mostrar teléfono y correo"
              valor={encabezado.mostrarContacto}
              alCambiar={(v) => fijar('encabezado', 'mostrarContacto', v)}
            />
          </Seccion>

          <Seccion titulo="Datos del receptor">
            <div className="fila">
              <Opciones
                etiqueta="Diseño"
                valor={receptor.diseno}
                opciones={{
                  tabla: 'Tabla de cuatro columnas',
                  'dos-columnas': 'Dos columnas',
                  bloque: 'Bloque (nombre destacado)',
                }}
                alCambiar={(v) => fijar('receptor', 'diseno', v)}
              />
              <Opciones
                etiqueta="Borde"
                valor={receptor.borde}
                opciones={{
                  ninguno: 'Sin borde',
                  fino: 'Fino',
                  grueso: 'Grueso (color principal)',
                  redondeado: 'Redondeado',
                }}
                alCambiar={(v) => fijar('receptor', 'borde', v)}
              />
            </div>
            <Campo etiqueta="Título sobre el recuadro (opcional)">
              <input
                maxLength={40}
                value={receptor.titulo ?? ''}
                placeholder="Datos del cliente"
                onChange={(e) => fijar('receptor', 'titulo', e.target.value)}
              />
            </Campo>
            <Si
              etiqueta="Fondo suave"
              valor={receptor.fondo}
              alCambiar={(v) => fijar('receptor', 'fondo', v)}
            />
            <Si
              etiqueta="Mostrar el giro"
              valor={receptor.mostrarGiro}
              alCambiar={(v) => fijar('receptor', 'mostrarGiro', v)}
            />
            <Si
              etiqueta="Mostrar contacto y correo"
              valor={receptor.mostrarContacto}
              alCambiar={(v) => fijar('receptor', 'mostrarContacto', v)}
            />
          </Seccion>

          <Seccion titulo="Tabla de detalle">
            <Si
              etiqueta="Columna de código"
              valor={detalle.mostrarCodigo}
              alCambiar={(v) => fijar('detalle', 'mostrarCodigo', v)}
            />
            <Si
              etiqueta="Columna de unidad"
              valor={detalle.mostrarUnidad}
              alCambiar={(v) => fijar('detalle', 'mostrarUnidad', v)}
            />
            <Si
              etiqueta="Descripción bajo el nombre (ocupa líneas)"
              valor={detalle.mostrarDescripcion}
              alCambiar={(v) => fijar('detalle', 'mostrarDescripcion', v)}
            />
            <Opciones
              etiqueta="Alto de la tabla"
              valor={detalle.alto}
              opciones={{
                contenido: 'Según el contenido',
                'hasta-pie': 'Fijo, hasta el pie (todas las hojas iguales)',
              }}
              alCambiar={(v) => fijar('detalle', 'alto', v)}
            />
            {detalle.alto === 'hasta-pie' &&
              (detalle.bordes === 'horizontales' || detalle.bordes === 'ninguno') && (
                <p className="tenue">
                  Para que las columnas bajen hasta el pie, elija líneas entre columnas o
                  cuadrícula.
                </p>
              )}
            <div className="fila">
              <Opciones
                etiqueta="Líneas interiores"
                valor={detalle.bordes}
                opciones={LINEAS}
                alCambiar={(v) => fijar('detalle', 'bordes', v)}
              />
              <Opciones
                etiqueta="Contorno"
                valor={detalle.contorno}
                opciones={CONTORNOS}
                alCambiar={(v) => fijar('detalle', 'contorno', v)}
              />
              <Numero
                etiqueta="Letra"
                unidad="pt"
                paso={0.5}
                valor={detalle.tamanoLetra}
                min={6.5}
                max={12}
                alCambiar={(v) => fijar('detalle', 'tamanoLetra', v)}
              />
            </div>
            <div className="fila">
              <Opciones
                etiqueta="Descuento por línea"
                valor={detalle.descuento}
                opciones={{ 'bajo-precio': 'Bajo el precio', columna: 'En una columna propia' }}
                alCambiar={(v) => fijar('detalle', 'descuento', v)}
              />
              <Opciones
                etiqueta="Mostrar el descuento como"
                valor={detalle.formatoDescuento}
                opciones={{
                  monto: 'Monto descontado',
                  porcentaje: 'Porcentaje',
                  ambos: 'Porcentaje y monto',
                }}
                alCambiar={(v) => fijar('detalle', 'formatoDescuento', v)}
              />
            </div>
            <Si
              etiqueta="Filas alternadas con fondo suave"
              valor={detalle.filasAlternas}
              alCambiar={(v) => fijar('detalle', 'filasAlternas', v)}
            />
            <div className="fila">
              <Color
                etiqueta="Fondo del encabezado"
                valor={detalle.colorEncabezado ?? pagina.colorPrimario}
                alCambiar={(v) => fijar('detalle', 'colorEncabezado', v)}
              />
              <Color
                etiqueta="Texto del encabezado"
                valor={detalle.colorTextoEncabezado}
                alCambiar={(v) => fijar('detalle', 'colorTextoEncabezado', v)}
              />
            </div>
            {detalle.colorEncabezado && (
              <button
                className="enlace"
                onClick={() => fijar('detalle', 'colorEncabezado', undefined)}
              >
                Usar el color principal
              </button>
            )}
            <p className="tenue">Títulos de las columnas</p>
            <div className="rejilla-titulos">
              {(
                [
                  ['codigo', 'Código'],
                  ['detalle', 'Detalle'],
                  ['cantidad', 'Cantidad'],
                  ['unidad', 'Unidad'],
                  ['precio', 'Precio unitario'],
                  ['descuento', 'Descuento'],
                  ['total', 'Total'],
                ] as const
              ).map(([k, etiqueta]) => (
                <Campo key={k} etiqueta={etiqueta}>
                  <input
                    maxLength={k === 'unidad' ? 12 : k === 'detalle' ? 30 : 20}
                    value={detalle.titulos[k]}
                    onChange={(e) =>
                      fijar('detalle', 'titulos', { ...detalle.titulos, [k]: e.target.value })
                    }
                  />
                </Campo>
              ))}
            </div>
          </Seccion>

          <Seccion titulo="Referencias">
            <p className="tenue">
              Orden de compra, guía, cotización u otro documento citado. En las notas de crédito y
              débito la fecha y la razón siempre se imprimen (el SII las exige).
            </p>
            <div className="fila">
              <Opciones
                etiqueta="Ubicación"
                valor={referencias.ubicacion}
                opciones={{
                  'junto-totales': 'Junto a los totales',
                  'bajo-detalle': 'Bajo el detalle, a todo el ancho',
                  'sobre-detalle': 'Sobre el detalle, a todo el ancho',
                }}
                alCambiar={(v) => fijar('referencias', 'ubicacion', v)}
              />
              <Numero
                etiqueta="Letra"
                unidad="pt"
                paso={0.5}
                valor={referencias.tamanoLetra}
                min={6}
                max={12}
                alCambiar={(v) => fijar('referencias', 'tamanoLetra', v)}
              />
            </div>
            {referencias.ubicacion !== 'junto-totales' && (
              <p className="tenue">A todo el ancho ocupa líneas que el detalle pierde.</p>
            )}
            <Campo etiqueta="Título sobre la tabla (opcional)">
              <input
                maxLength={40}
                value={referencias.titulo ?? ''}
                placeholder="Referencias"
                onChange={(e) => fijar('referencias', 'titulo', e.target.value)}
              />
            </Campo>
            <div className="fila">
              <Opciones
                etiqueta="Líneas interiores"
                valor={referencias.bordes}
                opciones={LINEAS}
                alCambiar={(v) => fijar('referencias', 'bordes', v)}
              />
              <Opciones
                etiqueta="Contorno"
                valor={referencias.contorno}
                opciones={CONTORNOS}
                alCambiar={(v) => fijar('referencias', 'contorno', v)}
              />
            </div>
            <div className="fila">
              <Color
                etiqueta="Fondo del encabezado"
                valor={
                  referencias.colorEncabezado ?? detalle.colorEncabezado ?? pagina.colorPrimario
                }
                alCambiar={(v) => fijar('referencias', 'colorEncabezado', v)}
              />
              <Color
                etiqueta="Texto del encabezado"
                valor={referencias.colorTextoEncabezado ?? detalle.colorTextoEncabezado}
                alCambiar={(v) => fijar('referencias', 'colorTextoEncabezado', v)}
              />
            </div>
            {(referencias.colorEncabezado || referencias.colorTextoEncabezado) && (
              <button
                className="enlace"
                onClick={() =>
                  setC((x) => ({
                    ...x,
                    referencias: {
                      ...x.referencias,
                      colorEncabezado: undefined,
                      colorTextoEncabezado: undefined,
                    },
                  }))
                }
              >
                Usar los colores del detalle
              </button>
            )}
            <Si
              etiqueta="Columna de fecha"
              valor={referencias.mostrarFecha}
              alCambiar={(v) => fijar('referencias', 'mostrarFecha', v)}
            />
            <Opciones
              etiqueta="Columna de razón"
              valor={referencias.razon}
              opciones={{
                'si-hay': 'Sólo si alguna referencia la trae',
                siempre: 'Siempre',
                nunca: 'Nunca',
              }}
              alCambiar={(v) => fijar('referencias', 'razon', v)}
            />
            <p className="tenue">Títulos de las columnas</p>
            <div className="rejilla-titulos">
              {(
                [
                  ['documento', 'Documento', 30],
                  ['folio', 'Folio', 20],
                  ['fecha', 'Fecha', 20],
                  ['razon', 'Razón', 30],
                ] as const
              ).map(([k, etiqueta, max]) => (
                <Campo key={k} etiqueta={etiqueta}>
                  <input
                    maxLength={max}
                    value={referencias.titulos[k]}
                    onChange={(e) =>
                      fijar('referencias', 'titulos', {
                        ...referencias.titulos,
                        [k]: e.target.value,
                      })
                    }
                  />
                </Campo>
              ))}
            </div>
          </Seccion>

          <Seccion titulo="Totales">
            <div className="fila">
              <Numero
                etiqueta="Ancho"
                unidad="mm"
                valor={totales.anchoMm}
                min={45}
                max={110}
                alCambiar={(v) => fijar('totales', 'anchoMm', v)}
              />
              <Opciones
                etiqueta="Borde"
                valor={totales.borde}
                opciones={{
                  ninguno: 'Sin borde',
                  linea: 'Línea sobre el total',
                  recuadro: 'Recuadro',
                }}
                alCambiar={(v) => fijar('totales', 'borde', v)}
              />
            </div>
            <Si
              etiqueta="Fondo suave"
              valor={totales.fondo}
              alCambiar={(v) => fijar('totales', 'fondo', v)}
            />
            <Si
              etiqueta="Total destacado (franja del color principal)"
              valor={totales.totalDestacado}
              alCambiar={(v) => fijar('totales', 'totalDestacado', v)}
            />
            <Si
              etiqueta="Total en letras"
              valor={totales.mostrarEnLetras}
              alCambiar={(v) => fijar('totales', 'mostrarEnLetras', v)}
            />
          </Seccion>

          <Seccion titulo="Textos">
            <Aviso tipo="alerta">
              El SII no admite textos con tratos comerciales o convenios especiales con un cliente
              (manual de muestras impresas). Datos bancarios, condiciones generales o contacto, sí.
            </Aviso>
            <BloquesTexto
              bloques={textos.bloques}
              alCambiar={(bloques) => fijar('textos', 'bloques', bloques)}
            />
          </Seccion>

          <Seccion titulo="Timbre y acuse de recibo">
            <p className="tenue">
              El timbre, sus leyendas y el texto del acuse los fija el SII: el timbre va al pie, a 2
              cm del borde izquierdo del papel, entre 5 y 9 cm de ancho, con las leyendas de su
              mismo ancho. El acuse sólo aparece en la copia cedible; al lado del timbre usa el
              resto del ancho.
            </p>
            <div className="fila">
              <Opciones
                etiqueta="Acuse de recibo"
                valor={timbre.acuse}
                opciones={{ 'al-lado': 'Al lado del timbre', debajo: 'Debajo, a todo el ancho' }}
                alCambiar={(v) => fijar('timbre', 'acuse', v)}
              />
              <Opciones
                etiqueta="Borde del acuse"
                valor={timbre.bordeAcuse}
                opciones={{
                  ninguno: 'Sin borde',
                  fino: 'Fino',
                  grueso: 'Grueso',
                  redondeado: 'Redondeado',
                }}
                alCambiar={(v) => fijar('timbre', 'bordeAcuse', v)}
              />
            </div>
          </Seccion>
        </fieldset>

        <Capacidad c={plantilla.capacidad} />
        {sinGuardar && (
          <p className="tenue">
            Hay cambios sin guardar: la capacidad se vuelve a medir al guardar.
          </p>
        )}
        {ocupado && <p className="tenue">{ocupado}</p>}
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button disabled={!sinGuardar || !!ocupado} onClick={() => setC(plantilla.config)}>
            Descartar cambios
          </button>
          <button disabled={!!ocupado} onClick={() => void pdf()}>
            Ver PDF
          </button>
          <button
            className="primario"
            disabled={!sinGuardar || !!ocupado || !admin}
            title={admin ? undefined : 'Sólo un administrador guarda plantillas'}
            onClick={() => void guardar()}
          >
            Guardar
          </button>
        </div>
      </div>
      <div className="vista-previa">
        <div className="segmentos" role="group" aria-label="Ver la plantilla como">
          {TIPOS.map((t) => (
            <button
              key={t}
              className={tipo === t ? 'activo' : ''}
              aria-pressed={tipo === t}
              title={marcados.includes(t) ? 'Se imprime con esta plantilla' : undefined}
              onClick={() => alCambiarTipo(t)}
            >
              {TIPO_BOTON[t]}
              {marcados.includes(t) && ' •'}
            </button>
          ))}
        </div>
        {html ? (
          <Hoja html={html} papel={pagina.papel} />
        ) : (
          <Cargando texto="Generando vista previa…" />
        )}
      </div>
    </div>
  );
}

// --- Bloques de texto -------------------------------------------------------------------------

const UBICACIONES: Record<BloqueTexto['ubicacion'], string> = {
  'bajo-encabezado': 'Bajo el encabezado',
  'sobre-detalle': 'Sobre el detalle',
  'junto-totales': 'Junto a los totales',
  pie: 'Al pie, sobre el timbre',
};

/**
 * Textos libres: cada uno con su ubicación, los documentos donde aparece (ninguno marcado: en
 * todos), un título destacado opcional y su borde. Varios pueden ir en la misma ubicación.
 */
function BloquesTexto({
  bloques,
  alCambiar,
}: {
  bloques: BloqueTexto[];
  alCambiar: (b: BloqueTexto[]) => void;
}) {
  const cambiar = (i: number, p: Partial<BloqueTexto>) =>
    alCambiar(bloques.map((b, j) => (j === i ? { ...b, ...p } : b)));
  const mover = (i: number, d: -1 | 1) => {
    const otro = i + d;
    if (otro < 0 || otro >= bloques.length) return;
    const copia = [...bloques];
    [copia[i], copia[otro]] = [copia[otro]!, copia[i]!];
    alCambiar(copia);
  };
  return (
    <div className="pila">
      {bloques.length === 0 && (
        <p className="tenue">
          Sin textos. Agregue uno para datos de transferencia, condiciones, etc.
        </p>
      )}
      {bloques.map((b, i) => (
        <div key={i} className="bloque-texto pila">
          <div className="fila">
            <Opciones
              etiqueta="Ubicación"
              valor={b.ubicacion}
              opciones={UBICACIONES}
              alCambiar={(v) => cambiar(i, { ubicacion: v })}
            />
            <Opciones
              etiqueta="Borde"
              valor={b.borde}
              opciones={{
                ninguno: 'Sin borde',
                fino: 'Fino',
                grueso: 'Grueso',
                redondeado: 'Redondeado',
              }}
              alCambiar={(v) => cambiar(i, { borde: v })}
            />
          </div>
          <Campo etiqueta="Título (opcional, destacado)">
            <input
              maxLength={80}
              value={b.titulo ?? ''}
              placeholder="Datos bancarios"
              onChange={(e) => cambiar(i, { titulo: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Texto">
            <textarea
              rows={3}
              maxLength={1500}
              value={b.contenido}
              onChange={(e) => cambiar(i, { contenido: e.target.value })}
            />
          </Campo>
          <div>
            <span className="tenue">Mostrar en: </span>
            <label className="interruptor en-linea">
              <input
                type="checkbox"
                checked={b.tipos.length === 0}
                onChange={() => cambiar(i, { tipos: [] })}
              />
              Todos
            </label>
            {TIPOS.map((t) => (
              <label key={t} className="interruptor en-linea">
                <input
                  type="checkbox"
                  checked={b.tipos.includes(t)}
                  onChange={(e) =>
                    cambiar(i, {
                      tipos: e.target.checked
                        ? [...b.tipos, t].sort((x, y) => x - y)
                        : b.tipos.filter((x) => x !== t),
                    })
                  }
                />
                {etiquetaTipo(t)}
              </label>
            ))}
          </div>
          <div className="acciones izquierda">
            <Si
              etiqueta="Fondo suave"
              valor={b.fondo}
              alCambiar={(v) => cambiar(i, { fondo: v })}
            />
            <button className="enlace" disabled={i === 0} onClick={() => mover(i, -1)}>
              Subir
            </button>
            <button
              className="enlace"
              disabled={i === bloques.length - 1}
              onClick={() => mover(i, 1)}
            >
              Bajar
            </button>
            <button className="enlace" onClick={() => alCambiar(bloques.filter((_, j) => j !== i))}>
              Quitar
            </button>
          </div>
        </div>
      ))}
      <div className="acciones izquierda">
        <button
          disabled={bloques.length >= 12}
          onClick={() =>
            alCambiar([
              ...bloques,
              { ubicacion: 'pie', tipos: [], contenido: '', borde: 'ninguno', fondo: false },
            ])
          }
        >
          + Agregar texto
        </button>
      </div>
    </div>
  );
}

// --- Controles ----------------------------------------------------------------------------------

function Seccion({
  titulo,
  abierta,
  children,
}: {
  titulo: string;
  abierta?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="seccion-plantilla" open={abierta}>
      <summary>{titulo}</summary>
      <div className="pila">{children}</div>
    </details>
  );
}

function Numero({
  etiqueta,
  unidad,
  valor,
  min,
  max,
  paso = 1,
  alCambiar,
}: {
  etiqueta: string;
  unidad: string;
  valor: number;
  min: number;
  max: number;
  paso?: number;
  alCambiar: (v: number) => void;
}) {
  // El texto se escribe libre: corregirlo en cada tecla convertía «1» en el mínimo antes de poder
  // escribir «18». Un valor dentro del rango se aplica al tiro; fuera de rango, al salir del campo.
  const [texto, setTexto] = useState(String(valor));
  useEffect(() => setTexto(String(valor)), [valor]);
  const confirmar = () => {
    const n = Number(texto.replace(',', '.'));
    const v = Number.isFinite(n) && texto.trim() !== '' ? Math.min(max, Math.max(min, n)) : valor;
    setTexto(String(v));
    if (v !== valor) alCambiar(v);
  };
  return (
    <Campo etiqueta={`${etiqueta} (${unidad})`} ayuda={`${min} a ${max}`} ancho="corto">
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={paso}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max) {
            alCambiar(n);
          }
        }}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') confirmar();
        }}
      />
    </Campo>
  );
}

function Opciones<T extends string>({
  etiqueta,
  valor,
  opciones,
  alCambiar,
}: {
  etiqueta: string;
  valor: T;
  opciones: Record<T, string>;
  alCambiar: (v: T) => void;
}) {
  return (
    <Campo etiqueta={etiqueta} ancho="medio">
      <select value={valor} onChange={(e) => alCambiar(e.target.value as T)}>
        {(Object.entries(opciones) as Array<[T, string]>).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </Campo>
  );
}

function Color({
  etiqueta,
  valor,
  alCambiar,
}: {
  etiqueta: string;
  valor: string;
  alCambiar: (v: string) => void;
}) {
  return (
    <Campo etiqueta={etiqueta} ancho="corto">
      <input type="color" value={valor} onChange={(e) => alCambiar(e.target.value)} />
    </Campo>
  );
}

function Si({
  etiqueta,
  valor,
  alCambiar,
}: {
  etiqueta: string;
  valor: boolean;
  alCambiar: (v: boolean) => void;
}) {
  return (
    <label className="interruptor">
      <input type="checkbox" checked={valor} onChange={(e) => alCambiar(e.target.checked)} />
      {etiqueta}
    </label>
  );
}

function Area({
  etiqueta,
  valor,
  max,
  filas = 2,
  alCambiar,
}: {
  etiqueta: string;
  valor: string | undefined;
  max: number;
  filas?: number;
  alCambiar: (v: string | undefined) => void;
}) {
  return (
    <Campo etiqueta={etiqueta}>
      <textarea
        rows={filas}
        maxLength={max}
        value={valor ?? ''}
        onChange={(e) => alCambiar(e.target.value)}
      />
    </Campo>
  );
}

/**
 * La hoja a su ancho real (8,5 in), reducida para caber en la columna: así se ve el documento
 * completo y con las proporciones del PDF, también en una pantalla angosta.
 */
function Hoja({ html, papel }: { html: string; papel: PlantillaConfig['pagina']['papel'] }) {
  const marco = useRef<HTMLDivElement>(null);
  const [escala, setEscala] = useState(1);
  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const medir = () => setEscala(Math.min(1, el.clientWidth / HOJA.ancho));
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  const alto = HOJA.alto[papel];
  return (
    <div ref={marco} className="hoja-marco">
      <div style={{ width: HOJA.ancho * escala, height: alto * escala }}>
        <iframe
          title="Vista previa del documento"
          srcDoc={html}
          sandbox=""
          style={{
            width: HOJA.ancho,
            height: alto,
            transform: `scale(${escala})`,
            transformOrigin: '0 0',
          }}
        />
      </div>
    </div>
  );
}

/** Quita textos vacíos para que el esquema del servidor los trate como ausentes. */
function limpiar(c: PlantillaConfig): PlantillaConfig {
  const vacio = (v: string | undefined) => (v?.trim() ? v : undefined);
  return {
    ...c,
    logo: { ...c.logo, dataUrl: c.logo.dataUrl || undefined },
    receptor: { ...c.receptor, titulo: vacio(c.receptor.titulo) },
    referencias: { ...c.referencias, titulo: vacio(c.referencias.titulo) },
    textos: {
      bloques: c.textos.bloques
        .filter((b) => b.contenido.trim() || b.titulo?.trim())
        .map((b) => ({ ...b, titulo: vacio(b.titulo) })),
    },
  };
}

// --- Modales ------------------------------------------------------------------------------------

function NuevaPlantilla({
  emisorId,
  plantillas,
  desde,
  alCerrar,
  alCrear,
}: {
  emisorId: string;
  plantillas: Plantilla[];
  desde: Plantilla;
  alCerrar: () => void;
  alCrear: (p: Plantilla) => void;
}) {
  const [origen, setOrigen] = useState<BasePlantilla | 'copia'>('clasica');
  const [conLogo, setConLogo] = useState(true);
  const hayLogo = plantillas.some((p) => p.config.logo.dataUrl);
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const repetido = useMemo(
    () => plantillas.some((p) => p.nombre.toLowerCase() === nombre.trim().toLowerCase()),
    [plantillas, nombre],
  );
  const crear = async () => {
    setOcupado(true);
    setError(null);
    try {
      alCrear(
        await post<Plantilla>(`/emisores/${emisorId}/plantillas`, {
          nombre: nombre.trim(),
          ...(origen === 'copia' ? { copiarDe: desde.id } : { base: origen, conLogo }),
        }),
      );
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Modal titulo="Nueva plantilla" alCerrar={alCerrar} ancho={560}>
      <div className="pila">
        <p className="tenue">Parta de una base o de una copia y modifíquela después.</p>
        {(Object.keys(BASES) as BasePlantilla[]).map((b) => (
          <label key={b} className="interruptor">
            <input type="radio" checked={origen === b} onChange={() => setOrigen(b)} />
            <span>
              <strong>{BASES[b].nombre}</strong> · {BASES[b].descripcion}
            </span>
          </label>
        ))}
        <label className="interruptor">
          <input type="radio" checked={origen === 'copia'} onChange={() => setOrigen('copia')} />
          <span>
            <strong>Copia de «{desde.nombre}»</strong> · con su logo, colores y textos
          </span>
        </label>
        {origen !== 'copia' && hayLogo && (
          <label className="interruptor">
            <input
              type="checkbox"
              checked={conLogo}
              onChange={(e) => setConLogo(e.target.checked)}
            />
            Usar el logo de la plantilla predeterminada
          </label>
        )}
        <Campo etiqueta="Nombre">
          <input
            autoFocus
            maxLength={60}
            value={nombre}
            placeholder="Facturas con logo"
            onChange={(e) => setNombre(e.target.value)}
          />
        </Campo>
        <Aviso tipo="alerta">{repetido ? 'Ya hay una plantilla con ese nombre' : null}</Aviso>
        {ocupado && <p className="tenue">Creando y midiendo cuántas líneas caben…</p>}
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button
            className="primario"
            disabled={!nombre.trim() || repetido || ocupado}
            onClick={() => void crear()}
          >
            Crear
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Renombrar({
  plantilla,
  alCerrar,
  alGuardar,
}: {
  plantilla: Plantilla;
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const [nombre, setNombre] = useState(plantilla.nombre);
  const [error, setError] = useState<string | null>(null);
  const guardar = async () => {
    try {
      await patch(`/plantillas/${plantilla.id}`, { nombre: nombre.trim() });
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <Modal titulo="Renombrar plantilla" alCerrar={alCerrar} ancho={480}>
      <div className="pila">
        <Campo etiqueta="Nombre">
          <input
            autoFocus
            maxLength={60}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </Campo>
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button
            className="primario"
            disabled={!nombre.trim() || nombre.trim() === plantilla.nombre}
            onClick={() => void guardar()}
          >
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Asignar({
  emisorId,
  datos,
  alCerrar,
  alGuardar,
}: {
  emisorId: string;
  datos: PlantillasEmisor;
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const [predeterminada, setPredeterminada] = useState(datos.predeterminadaId);
  const [porTipo, setPorTipo] = useState<Record<string, string>>(datos.porTipo);
  const [error, setError] = useState<string | null>(null);
  const guardar = async () => {
    try {
      await api('PUT', `/emisores/${emisorId}/plantillas/asignacion`, {
        predeterminadaId: predeterminada,
        porTipo,
      });
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <Modal titulo="Plantilla de cada documento" alCerrar={alCerrar} ancho={560}>
      <div className="pila">
        <Campo etiqueta="Predeterminada (todos los documentos sin una propia)">
          <select value={predeterminada} onChange={(e) => setPredeterminada(e.target.value)}>
            {datos.plantillas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </Campo>
        {TIPOS.map((t) => (
          <Campo key={t} etiqueta={etiquetaTipo(t)}>
            <select
              value={porTipo[String(t)] ?? ''}
              onChange={(e) => {
                const resto = { ...porTipo };
                if (e.target.value) resto[String(t)] = e.target.value;
                else delete resto[String(t)];
                setPorTipo(resto);
              }}
            >
              <option value="">La predeterminada</option>
              {datos.plantillas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </Campo>
        ))}
        <p className="tenue">Los PDF ya generados se rehacen con la plantilla nueva al abrirlos.</p>
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button className="primario" onClick={() => void guardar()}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
