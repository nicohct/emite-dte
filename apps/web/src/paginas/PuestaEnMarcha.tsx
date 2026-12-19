import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { get, mensajeDeError, patch, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { fecha, nombreTipo, rut } from '../formato';
import { useCarga } from '../hooks';
import type { Emisor, PasosPuestaEnMarcha, PlantillaConfig } from '../tipos';
import { FormCaf, FormCertificado } from './Folios';
import { NuevoEmisor } from './NuevoEmisor';

/**
 * Alta del primer administrador en una instalación sin usuarios (ADR-019). El código de un solo
 * uso está en el log de la API: sólo quien administra el servidor puede tomar la instalación.
 */
export function PrimerAdministrador({ alCrear }: { alCrear: () => void }) {
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [repetida, setRepetida] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const problema =
    clave && clave.length < 12
      ? 'Al menos 12 caracteres'
      : repetida && clave !== repetida
        ? 'Las contraseñas no coinciden'
        : null;

  const crear = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      await post('/puesta-en-marcha/administrador', { codigo, nombre, email, clave });
      setClave('');
      setRepetida('');
      alCrear();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="pantalla-ingreso">
      <form className="tarjeta ingreso" onSubmit={(e) => void crear(e)}>
        <div className="marca oscura">
          Emite <span>DTE</span>
        </div>
        <h1>Puesta en marcha</h1>
        <p className="tenue">
          Esta instalación todavía no tiene usuarios. Cree el primer administrador con el código de
          un solo uso que la aplicación escribió en su registro al arrancar. En el servidor:
        </p>
        <pre className="bloque-codigo">
          {'docker compose -p <proyecto> -f docker-compose.prod.yml logs app | grep codigo'}
        </pre>
        <Campo etiqueta="Código de puesta en marcha">
          <input
            className="mono"
            autoComplete="off"
            autoFocus
            required
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
          />
        </Campo>
        <Campo etiqueta="Su nombre">
          <input
            autoComplete="name"
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </Campo>
        <Campo etiqueta="Correo">
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Campo>
        <Campo etiqueta="Contraseña" ayuda="Al menos 12 caracteres; una frase larga sirve">
          <input
            type="password"
            autoComplete="new-password"
            required
            value={clave}
            onChange={(e) => setClave(e.target.value)}
          />
        </Campo>
        <Campo etiqueta="Repita la contraseña">
          <input
            type="password"
            autoComplete="new-password"
            required
            value={repetida}
            onChange={(e) => setRepetida(e.target.value)}
          />
        </Campo>
        <Aviso tipo="alerta">{problema}</Aviso>
        <Aviso>{error}</Aviso>
        <button
          className="primario"
          type="submit"
          disabled={
            ocupado || !codigo || !nombre || !email || clave.length < 12 || clave !== repetida
          }
        >
          {ocupado ? 'Creando…' : 'Crear administrador'}
        </button>
      </form>
    </div>
  );
}

function Paso({
  numero,
  titulo,
  listo,
  opcional,
  children,
}: {
  numero: number;
  titulo: string;
  listo: boolean;
  opcional?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="tarjeta pila">
      <div className="titulo">
        <h2>
          {numero}. {titulo}
        </h2>
        <span className={`insignia ${listo ? 'verde' : opcional ? 'gris' : 'amarillo'}`}>
          {listo ? 'Listo' : opcional ? 'Opcional por ahora' : 'Pendiente'}
        </span>
      </div>
      {children}
    </section>
  );
}

/**
 * Asistente de puesta en marcha: emisor y certificado, CAF y plantilla, con las mismas rutas que
 * las pantallas de cada cosa. Sin emisor muestra sólo el alta; con uno, el estado de cada paso.
 */
export function PuestaEnMarcha({
  emisor,
  alCrearEmisor,
}: {
  emisor?: Emisor;
  alCrearEmisor: (e: Emisor) => void;
}) {
  const pasos = useCarga(() => get<PasosPuestaEnMarcha>('/puesta-en-marcha/pasos'), [emisor?.id]);
  const [modal, setModal] = useState<'caf' | 'certificado' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const p = pasos.datos?.emisores.find((e) => e.id === emisor?.id);

  const plantillaPorDefecto = async () => {
    if (!emisor) return;
    setOcupado(true);
    setError(null);
    try {
      const actual = await get<PlantillaConfig>(`/emisores/${emisor.id}/plantilla`);
      await patch(`/emisores/${emisor.id}/plantilla`, actual);
      pasos.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Puesta en marcha</h1>
      </div>
      <p className="tenue">
        Cuatro pasos para empezar a emitir. Cada uno se puede retomar aquí o en su pantalla de
        siempre. La casilla de correo (SMTP e IMAP) se configura en el archivo <code>.env</code> del
        servidor.
      </p>
      <Aviso>{pasos.error ?? error}</Aviso>
      {pasos.cargando && !pasos.datos && <Cargando />}

      <Paso numero={1} titulo="Administrador" listo>
        <p className="tenue">
          Ya tiene una cuenta de administrador. Las demás personas se agregan en «Usuarios».
        </p>
      </Paso>

      <Paso numero={2} titulo="Emisor y certificado digital" listo={!!p?.certificado}>
        {!emisor ? (
          <NuevoEmisor alCrear={alCrearEmisor} incrustado />
        ) : (
          <>
            <p>
              <strong>{emisor.razonSocial}</strong> · {rut(emisor.rut)} ·{' '}
              {emisor.ambiente === 'produccion' ? 'Producción' : 'Certificación (Maullin)'} ·
              resolución {emisor.nroResolucion}
              {emisor.fechaResolucion && ` del ${fecha(emisor.fechaResolucion)}`}
            </p>
            {p?.certificado ? (
              <p className="tenue">
                Certificado de {p.certificado.nombreTitular}, vigente hasta{' '}
                {fecha(p.certificado.vigenteHasta)}.
              </p>
            ) : (
              <>
                <Aviso tipo="alerta">Falta el certificado digital: sin él no se firma.</Aviso>
                <div className="acciones">
                  <button className="primario" onClick={() => setModal('certificado')}>
                    Cargar certificado
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </Paso>

      <Paso
        numero={3}
        titulo="Folios (CAF)"
        listo={!!p && p.tiposConCaf.length > 0}
        opcional={!!p && p.tiposConCaf.length === 0}
      >
        <p className="tenue">
          Los CAF se piden en sii.cl («Timbraje electrónico») para cada tipo de documento y se
          cargan aquí. Sin CAF se puede revisar todo e importar el historial, pero no emitir.
        </p>
        {p && p.tiposConCaf.length > 0 && (
          <p>Con folios: {p.tiposConCaf.map(nombreTipo).join(', ')}.</p>
        )}
        <div className="acciones">
          <button disabled={!emisor} onClick={() => setModal('caf')}>
            Cargar CAF
          </button>
        </div>
      </Paso>

      <Paso numero={4} titulo="Plantilla del PDF" listo={!!p?.plantillaGuardada}>
        <p className="tenue">
          Logo, color, papel y textos del documento impreso. Se puede cambiar cuando quiera.
        </p>
        <div className="acciones">
          <button disabled={!emisor || ocupado} onClick={() => void plantillaPorDefecto()}>
            Usar la plantilla por defecto
          </button>
          {emisor ? (
            <Link className="boton primario" to="/plantilla">
              Abrir el editor
            </Link>
          ) : (
            <button className="primario" disabled>
              Abrir el editor
            </button>
          )}
        </div>
      </Paso>

      {p?.certificado && p.plantillaGuardada && (
        <Aviso tipo="ok">
          {p.tiposConCaf.length > 0
            ? 'Todo listo para emitir.'
            : 'Listo, salvo los CAF: cárguelos cuando el SII los entregue para empezar a emitir.'}{' '}
          El historial anterior se trae en «Traer desde el SII» e «Importar historial».
        </Aviso>
      )}

      {modal === 'caf' && emisor && (
        <Modal titulo="Cargar CAF" alCerrar={() => setModal(null)} ancho={560}>
          <FormCaf
            emisorId={emisor.id}
            alTerminar={() => {
              setModal(null);
              pasos.recargar();
            }}
          />
        </Modal>
      )}
      {modal === 'certificado' && emisor && (
        <Modal titulo="Cargar certificado digital" alCerrar={() => setModal(null)} ancho={560}>
          <FormCertificado
            emisorId={emisor.id}
            alTerminar={() => {
              setModal(null);
              pasos.recargar();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
