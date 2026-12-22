import { useEffect, useState } from 'react';
import { get, mensajeDeError, patch } from '../api';
import { Aviso, Campo } from '../componentes';
import { fecha, rut } from '../formato';
import { useDiferido, useEmisor, useSesion } from '../hooks';
import type { Emisor } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Tarjeta, TarjetaCabecera, TarjetaContenido, TarjetaTitulo } from '../ui/tarjeta';

interface Datos {
  razonSocial: string;
  giro: string;
  actecos: string;
  direccion: string;
  comuna: string;
  ciudad: string;
  telefono: string;
  email: string;
  nroResolucion: string;
  fechaResolucion: string;
  casillaIntercambio: string;
  oficinaSii: string;
  condicionesCotizacion: string;
  vigenciaCotizacionDias: string;
}

/** Para comparar unidades y comunas escritas con o sin tildes y mayúsculas. */
const comparable = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Unidad del SII que corresponde a la comuna escrita, según la tabla de oficinas del SII (la
 * sugiere la API; la confirma el emisor en sii.cl).
 */
function useUnidadSugerida(comuna: string): string | null {
  const diferida = useDiferido(comuna.trim(), 400);
  const [unidad, setUnidad] = useState<string | null>(null);
  useEffect(() => {
    let vigente = true;
    if (!diferida) {
      setUnidad(null);
      return;
    }
    get<{ unidad: string | null }>(`/emisores/unidad-sii?comuna=${encodeURIComponent(diferida)}`)
      .then((r) => vigente && setUnidad(r.unidad))
      .catch(() => vigente && setUnidad(null));
    return () => {
      vigente = false;
    };
  }, [diferida]);
  return unidad;
}

/** Los largos del esquema del SII (los mismos que valida la API). */
const LARGO = { razonSocial: 100, giro: 80, direccion: 60, comuna: 20, ciudad: 20 } as const;

function desdeEmisor(e: Emisor): Datos {
  return {
    razonSocial: e.razonSocial,
    giro: e.giro,
    actecos: e.actecos.join(', '),
    direccion: e.direccion,
    comuna: e.comuna,
    ciudad: e.ciudad,
    telefono: e.telefono ?? '',
    email: e.email ?? '',
    nroResolucion: String(e.nroResolucion),
    fechaResolucion: e.fechaResolucion?.slice(0, 10) ?? '',
    casillaIntercambio: e.casillaIntercambio ?? '',
    oficinaSii: e.oficinaSii ?? '',
    condicionesCotizacion: e.condicionesCotizacion ?? '',
    vigenciaCotizacionDias: e.vigenciaCotizacionDias ? String(e.vigenciaCotizacionDias) : '',
  };
}

/**
 * Datos tributarios del emisor: los que se escriben en cada documento nuevo (razón social, giro,
 * actividad, dirección de origen). Un cambio no toca los documentos ya emitidos ni el SII.
 */
export function DatosEmisor({ alGuardar }: { alGuardar: () => void }) {
  const { emisor } = useEmisor();
  const admin = useSesion().tiene('configuracion:modificar');
  const [datos, setDatos] = useState<Datos>(() => desdeEmisor(emisor));
  const version = `${emisor.id}|${emisor.updatedAt}`;
  const [base, setBase] = useState(version);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // Si cambia el emisor elegido (o se recargó desde la API), se parte de sus datos.
  if (version !== base) {
    setBase(version);
    setDatos(desdeEmisor(emisor));
  }
  const original = desdeEmisor(emisor);
  const sugerida = useUnidadSugerida(datos.comuna);
  const otraUnidad = !!sugerida && comparable(sugerida) !== comparable(datos.oficinaSii);
  const cambioComuna = comparable(datos.comuna) !== comparable(original.comuna);
  const sinGuardar = JSON.stringify(datos) !== JSON.stringify(original);
  const actecos = datos.actecos
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  const vigencia = datos.vigenciaCotizacionDias.trim()
    ? Number(datos.vigenciaCotizacionDias)
    : null;
  const problema =
    vigencia !== null && !(Number.isInteger(vigencia) && vigencia >= 1 && vigencia <= 365)
      ? 'La vigencia de las cotizaciones va en días, de 1 a 365'
      : actecos.length === 0 ||
          actecos.length > 4 ||
          actecos.some((n) => !Number.isInteger(n) || n <= 0)
        ? 'Entre 1 y 4 códigos de actividad, numéricos'
        : ['razonSocial', 'giro', 'direccion', 'comuna', 'ciudad'].some(
              (k) => !datos[k as keyof Datos].trim(),
            )
          ? 'Razón social, giro, dirección, comuna y ciudad son obligatorios'
          : null;

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    setMensaje(null);
    const opcional = (v: string) => (v.trim() ? v.trim() : null);
    try {
      await patch<Emisor>(`/emisores/${emisor.id}`, {
        razonSocial: datos.razonSocial.trim(),
        giro: datos.giro.trim(),
        actecos,
        direccion: datos.direccion.trim(),
        comuna: datos.comuna.trim(),
        ciudad: datos.ciudad.trim(),
        telefono: opcional(datos.telefono),
        email: opcional(datos.email),
        nroResolucion: Number(datos.nroResolucion) || 0,
        fechaResolucion: opcional(datos.fechaResolucion),
        casillaIntercambio: opcional(datos.casillaIntercambio),
        oficinaSii: opcional(datos.oficinaSii),
        condicionesCotizacion: opcional(datos.condicionesCotizacion),
        vigenciaCotizacionDias: vigencia,
      });
      setMensaje(
        'Datos guardados. Los documentos nuevos los usan; los emitidos conservan los suyos, también la unidad del SII.',
      );
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const campo = (k: keyof Datos, etiqueta: string, extra: { max?: number; tipo?: string } = {}) => (
    <Campo etiqueta={etiqueta} ancho={extra.max && extra.max <= 20 ? 'corto' : 'medio'}>
      <input
        type={extra.tipo ?? 'text'}
        value={datos[k]}
        maxLength={extra.max}
        readOnly={!admin}
        onChange={(e) => {
          setDatos({ ...datos, [k]: e.target.value });
          setMensaje(null);
        }}
      />
    </Campo>
  );

  return (
    <div className="ui mx-auto grid w-full max-w-5xl gap-4">
      <CabeceraPagina
        titulo="Datos del emisor"
        descripcion={
          <>
            {rut(emisor.rut)} ·{' '}
            {emisor.ambiente === 'produccion' ? 'Producción' : 'Certificación (Maullin)'}. Estos
            datos van dentro de cada documento nuevo y se imprimen en el PDF. Los ya emitidos
            conservan los suyos (están firmados). Cambiar algo aquí no lo cambia en el SII: un
            cambio de domicilio o de giro se hace primero en sii.cl y después se refleja aquí.
          </>
        }
      />

      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>En los documentos</TarjetaTitulo>
        </TarjetaCabecera>
        <TarjetaContenido className="pila">
          {campo('razonSocial', 'Razón social', { max: LARGO.razonSocial })}
          {campo('giro', 'Giro', { max: LARGO.giro })}
          {campo('actecos', 'Actividades económicas (hasta 4, separadas por coma; va la primera)')}
          <div className="fila">
            {campo('direccion', 'Dirección de origen', { max: LARGO.direccion })}
            {campo('comuna', 'Comuna', { max: LARGO.comuna })}
            {campo('ciudad', 'Ciudad', { max: LARGO.ciudad })}
          </div>
          <div className="fila">
            {campo('telefono', 'Teléfono', { max: 20 })}
            {campo('email', 'Correo de contacto', { tipo: 'email' })}
          </div>
        </TarjetaContenido>
      </Tarjeta>

      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>Autorización del SII</TarjetaTitulo>
        </TarjetaCabecera>
        <TarjetaContenido className="pila">
          <div className="fila">
            {campo('nroResolucion', 'N° de resolución', { max: 10 })}
            {campo('fechaResolucion', 'Fecha de resolución', { tipo: 'date' })}
            {campo('casillaIntercambio', 'Casilla de intercambio', { tipo: 'email' })}
            {campo('oficinaSii', 'Unidad del SII (va en el recuadro rojo)', { max: 40 })}
          </div>
          {otraUnidad && (
            <Aviso tipo="alerta">
              {cambioComuna ? 'Cambió la comuna. ' : ''}
              {datos.oficinaSii.trim()
                ? 'Según'
                : 'Falta la unidad del SII que exige el recuadro rojo; según'}{' '}
              la tabla de oficinas del SII, a {datos.comuna.trim()} le corresponde «{sugerida}».
              Confírmela en sii.cl antes de guardarla.{' '}
              {admin && (
                <button
                  className="enlace"
                  onClick={() => {
                    setDatos({ ...datos, oficinaSii: sugerida });
                    setMensaje(null);
                  }}
                >
                  Usar «{sugerida}»
                </button>
              )}
            </Aviso>
          )}
          {!sugerida && !datos.oficinaSii.trim() && (
            <Aviso tipo="alerta">
              Falta la unidad del SII: el recuadro rojo del documento la exige («S.I.I. - SANTIAGO
              CENTRO»). Es la unidad del domicilio de la empresa; aparece en sii.cl, en los datos
              del contribuyente.
            </Aviso>
          )}
          <p className="tenue">
            La unidad depende del domicilio: si la empresa se muda, primero se avisa el cambio en
            sii.cl y después se cambian aquí dirección, comuna y unidad. Cada documento guarda la
            unidad con que se emitió; el historial importado usa la de la comuna de su XML.
          </p>
          {emisor.fechaResolucion && (
            <p className="tenue">
              Resolución {emisor.nroResolucion} del {fecha(emisor.fechaResolucion)}: va en el pie de
              cada documento. La casilla de intercambio es la que el SII publica para que los
              proveedores envíen sus documentos; cambiarla aquí no la cambia en el SII.
            </p>
          )}
        </TarjetaContenido>
      </Tarjeta>

      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>Cotizaciones</TarjetaTitulo>
        </TarjetaCabecera>
        <TarjetaContenido className="pila">
          <p className="tenue">
            Lo que una cotización nueva propone por omisión. Se puede cambiar en cada cotización y
            no toca las ya hechas.
          </p>
          <Campo etiqueta="Vigencia (días)" ancho="corto" ayuda="Sin esto, 30 días">
            <input
              className="num"
              inputMode="numeric"
              value={datos.vigenciaCotizacionDias}
              readOnly={!admin}
              onChange={(e) => {
                setDatos({ ...datos, vigenciaCotizacionDias: e.target.value.replace(/\D/g, '') });
                setMensaje(null);
              }}
            />
          </Campo>
          <Campo
            etiqueta="Condiciones"
            ayuda="Forma de pago, plazo de entrega, garantía: van al PDF de la cotización"
          >
            <textarea
              rows={4}
              maxLength={2000}
              value={datos.condicionesCotizacion}
              readOnly={!admin}
              onChange={(e) => {
                setDatos({ ...datos, condicionesCotizacion: e.target.value });
                setMensaje(null);
              }}
            />
          </Campo>
        </TarjetaContenido>
      </Tarjeta>

      <Aviso tipo="alerta">{sinGuardar ? problema : null}</Aviso>
      <Aviso>{error}</Aviso>
      <Aviso tipo="ok">{mensaje}</Aviso>
      {admin ? (
        <div className="flex flex-wrap justify-end gap-2">
          <Boton
            disabled={!sinGuardar || ocupado}
            onClick={() => {
              setDatos(original);
              setMensaje(null);
            }}
          >
            Descartar cambios
          </Boton>
          <Boton
            variante="primario"
            disabled={!sinGuardar || ocupado || !!problema}
            onClick={() => void guardar()}
          >
            {ocupado ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      ) : (
        <p className="tenue">Sólo un administrador cambia estos datos.</p>
      )}
    </div>
  );
}
