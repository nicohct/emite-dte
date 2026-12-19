import { useEffect, useState } from 'react';
import { validarRut } from '@emite-dte/shared';
import { base64DesdeArchivo, get, mensajeDeError, patch, post } from '../api';
import { Aviso, Campo } from '../componentes';
import { fecha, rut } from '../formato';
import { useCarga } from '../hooks';
import type { ConsultaEmisorSii, Emisor } from '../tipos';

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
}

/** Los largos del esquema del SII (los mismos que valida `POST /emisores`). */
const LARGO = { razonSocial: 100, giro: 80, direccion: 60, comuna: 20, ciudad: 20 } as const;

function desdeConsulta(c: ConsultaEmisorSii): Datos {
  const r = c.contribuyente;
  return {
    razonSocial: r.razonSocial.slice(0, LARGO.razonSocial),
    giro: r.giro.slice(0, LARGO.giro),
    actecos: r.actecos.slice(0, 4).join(', '),
    direccion: r.direccion.slice(0, LARGO.direccion),
    comuna: r.comuna.slice(0, LARGO.comuna),
    ciudad: r.ciudad.slice(0, LARGO.ciudad),
    telefono: '',
    email: '',
    nroResolucion: String(r.nroResolucion ?? c.autorizado?.nroResolucion ?? 0),
    fechaResolucion: r.fechaResolucion ?? c.autorizado?.fechaResolucion ?? '',
    casillaIntercambio: c.autorizado?.correoIntercambio ?? '',
  };
}

/**
 * Crear un emisor con lo que entrega el SII: el certificado digital entra al portal (sin clave
 * tributaria) y trae razón social, giro, actividades, domicilio, resolución y casilla de
 * intercambio. Se revisa, se corrige si hace falta y se guarda con el certificado.
 */
export function NuevoEmisor({
  alCrear,
  incrustado,
}: {
  alCrear: (emisor: Emisor) => void;
  /** Dentro del asistente: sin título propio. */
  incrustado?: boolean;
}) {
  const [rutEmpresa, setRutEmpresa] = useState('');
  const [ambiente, setAmbiente] = useState<'certificacion' | 'produccion'>('certificacion');
  // Una instalación de certificación o de producción sólo admite emisores de su ambiente (la API
  // lo exige); sólo en desarrollo se elige.
  const salud = useCarga(() => get<{ ambiente: string }>('/salud'), []);
  const fijo =
    salud.datos?.ambiente === 'produccion' || salud.datos?.ambiente === 'certificacion'
      ? salud.datos.ambiente
      : null;
  useEffect(() => {
    if (fijo) setAmbiente(fijo);
  }, [fijo]);
  const [pfx, setPfx] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [consulta, setConsulta] = useState<ConsultaEmisorSii | null>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const consultar = async () => {
    if (!pfx) return;
    setError(null);
    setOcupado('Consultando al SII con el certificado (puede tardar unos segundos)…');
    try {
      const c = await post<ConsultaEmisorSii>('/emisores/consultar-sii', {
        rut: rutEmpresa,
        pfxBase64: await base64DesdeArchivo(pfx),
        clave,
        ambiente,
      });
      setConsulta(c);
      setDatos(desdeConsulta(c));
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const crear = async () => {
    if (!pfx || !datos || !consulta) return;
    setError(null);
    setOcupado('Creando el emisor y cargando el certificado…');
    const opcional = (v: string) => (v.trim() ? v.trim() : undefined);
    const cuerpo = {
      razonSocial: datos.razonSocial.trim(),
      giro: datos.giro.trim(),
      actecos: datos.actecos
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(Number),
      direccion: datos.direccion.trim(),
      comuna: datos.comuna.trim(),
      ciudad: datos.ciudad.trim(),
      telefono: opcional(datos.telefono),
      email: opcional(datos.email),
      nroResolucion: Number(datos.nroResolucion) || 0,
      fechaResolucion: opcional(datos.fechaResolucion),
      casillaIntercambio: opcional(datos.casillaIntercambio),
    };
    try {
      const emisor = consulta.emisorExistenteId
        ? await patch<Emisor>(`/emisores/${consulta.emisorExistenteId}`, cuerpo)
        : await post<Emisor>('/emisores', { rut: consulta.contribuyente.rut, ambiente, ...cuerpo });
      await post(`/emisores/${emisor.id}/certificados`, {
        pfxBase64: await base64DesdeArchivo(pfx),
        clave,
      });
      alCrear(emisor);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const campo = (k: keyof Datos, etiqueta: string, extra: { max?: number; tipo?: string } = {}) =>
    datos && (
      <Campo etiqueta={etiqueta} ancho={extra.max && extra.max <= 20 ? 'corto' : 'medio'}>
        <input
          type={extra.tipo ?? 'text'}
          value={datos[k]}
          maxLength={extra.max}
          onChange={(e) => setDatos({ ...datos, [k]: e.target.value })}
        />
      </Campo>
    );

  return (
    <div className="pila ancha">
      {!incrustado && (
        <div className="titulo">
          <h1>Nuevo emisor desde el SII</h1>
        </div>
      )}
      <p className="tenue">
        Con el certificado digital de un representante o usuario autorizado de la empresa, el
        sistema entra al SII y trae sus datos tributarios y la resolución que lo autoriza a emitir.
        La resolución es distinta en certificación (Maullin) y en producción: se lee la del ambiente
        elegido. La clave del certificado se guarda cifrada.
      </p>

      <section className="tarjeta pila">
        <div className="fila">
          <Campo etiqueta="RUT de la empresa" ancho="corto">
            <input
              value={rutEmpresa}
              placeholder="76.000.000-0"
              onChange={(e) => {
                setRutEmpresa(e.target.value);
                setConsulta(null);
              }}
            />
          </Campo>
          <Campo etiqueta="Ambiente" ancho="medio">
            <select
              value={ambiente}
              disabled={!!fijo || !salud.datos}
              title={fijo ? 'El de esta instalación' : undefined}
              onChange={(e) => {
                setAmbiente(e.target.value as typeof ambiente);
                setConsulta(null);
              }}
            >
              <option value="certificacion">Certificación (Maullin)</option>
              <option value="produccion">Producción</option>
            </select>
          </Campo>
        </div>
        <div className="fila">
          <Campo etiqueta="Certificado (.pfx o .p12)" ancho="medio">
            <input
              type="file"
              accept=".pfx,.p12,application/x-pkcs12"
              onChange={(e) => {
                setPfx(e.target.files?.[0] ?? null);
                setConsulta(null);
              }}
            />
          </Campo>
          <Campo etiqueta="Clave del certificado" ancho="medio">
            <input
              type="password"
              autoComplete="off"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
            />
          </Campo>
        </div>
        <div className="acciones">
          <button
            className="primario"
            disabled={!pfx || !clave || !validarRut(rutEmpresa) || !!ocupado || !salud.datos}
            onClick={() => void consultar()}
          >
            Consultar en el SII
          </button>
        </div>
        {ocupado && <p className="tenue">{ocupado}</p>}
        <Aviso>{error}</Aviso>
      </section>

      {consulta && datos && (
        <section className="tarjeta pila">
          <h2>Datos según el SII</h2>
          <p className="tenue">
            Certificado de {consulta.certificado.nombreTitular} (
            {rut(consulta.certificado.rutTitular)}), vigente hasta{' '}
            {fecha(consulta.certificado.vigenteHasta)}.
          </p>
          {consulta.emisorExistenteId && (
            <Aviso tipo="alerta">
              Ya existe un emisor con este RUT: se actualizarán sus datos y el certificado nuevo
              quedará como activo.
            </Aviso>
          )}
          {!consulta.autorizado && (
            <Aviso tipo="alerta">
              El SII no lo registra como contribuyente autorizado en este ambiente: revise la
              resolución antes de emitir.
            </Aviso>
          )}
          {campo('razonSocial', 'Razón social', { max: LARGO.razonSocial })}
          {campo('giro', 'Giro', { max: LARGO.giro })}
          {campo('actecos', 'Actividades económicas (hasta 4, separadas por coma)')}
          <div className="fila">
            {campo('direccion', 'Dirección', { max: LARGO.direccion })}
            {campo('comuna', 'Comuna', { max: LARGO.comuna })}
            {campo('ciudad', 'Ciudad', { max: LARGO.ciudad })}
          </div>
          <div className="fila">
            {campo('nroResolucion', 'N° de resolución', { max: 10 })}
            {campo('fechaResolucion', 'Fecha de resolución', { tipo: 'date' })}
          </div>
          <div className="fila">
            {campo('casillaIntercambio', 'Casilla de intercambio', { tipo: 'email' })}
            {campo('email', 'Correo de contacto', { tipo: 'email' })}
            {campo('telefono', 'Teléfono', { max: 20 })}
          </div>
          <div className="acciones">
            <button className="primario" disabled={!!ocupado} onClick={() => void crear()}>
              {consulta.emisorExistenteId ? 'Actualizar emisor' : 'Crear emisor'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
