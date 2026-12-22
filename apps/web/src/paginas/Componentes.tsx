import { FileText, PanelRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { ESTADOS } from '../formato';
import type { EstadoDte } from '../tipos';
import { avisar } from '../ui/avisos';
import { Boton } from '../ui/boton';
import { SelectorFecha } from '../ui/calendario';
import { Combobox } from '../ui/combobox';
import { useConfirmar } from '../ui/confirmacion';
import { PanelLateral } from '../ui/panel-lateral';
import { Ventana } from '../ui/ventana';
import { CabeceraPagina } from '../ui/cabecera';
import { AreaTexto, CampoFormulario, Entrada, Selector } from '../ui/campo';
import { EstadoSii, Insignia } from '../ui/insignia';
import {
  Tarjeta,
  TarjetaCabecera,
  TarjetaContenido,
  TarjetaDescripcion,
  TarjetaPie,
  TarjetaTitulo,
} from '../ui/tarjeta';
import { EstadoVacio } from '../ui/vacio';
import { siguienteOrden, TablaDatos, type ColumnaTabla, type Direccion } from '../ui/tabla-datos';

interface FilaEjemplo {
  id: string;
  folio: number;
  cliente: string;
  total: number;
  estado: EstadoDte;
}

const FILAS_EJEMPLO: FilaEjemplo[] = [
  { id: 'a', folio: 1203, cliente: 'Cliente de Prueba Ltda', total: 119000, estado: 'aceptado' },
  { id: 'b', folio: 1204, cliente: 'Comercial Ejemplo SpA', total: 59500, estado: 'enviado_sii' },
  { id: 'c', folio: 1205, cliente: 'Servicios Demo Ltda', total: 238000, estado: 'rechazado' },
];

const COLUMNAS_EJEMPLO: ColumnaTabla<FilaEjemplo>[] = [
  {
    clave: 'cliente',
    titulo: 'Cliente',
    orden: 'cliente',
    principal: true,
    celda: (f) => f.cliente,
  },
  { clave: 'folio', titulo: 'Folio', orden: 'folio', celda: (f) => f.folio },
  {
    clave: 'total',
    titulo: 'Total',
    orden: 'total',
    numero: true,
    celda: (f) => `$${f.total.toLocaleString('es-CL')}`,
  },
  { clave: 'estado', titulo: 'Estado', celda: (f) => <EstadoSii estado={f.estado} /> },
];

/**
 * Guía de los componentes base (src/ui), fuera del menú: sirve para revisarlos en claro y oscuro
 * y para la prueba de humo. Una pantalla nueva se arma con estas piezas.
 */
export function Componentes() {
  const confirmar = useConfirmar();
  const [ventana, setVentana] = useState(false);
  const [panel, setPanel] = useState(false);
  const [fecha, setFecha] = useState<string | null>(null);
  const [cliente, setCliente] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [orden, setOrden] = useState<{ orden: string; direccion: Direccion }>({
    orden: 'folio',
    direccion: 'asc',
  });
  const filasOrdenadas = [...FILAS_EJEMPLO].sort((a, b) => {
    const k = orden.orden as 'folio' | 'cliente' | 'total';
    const r = a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0;
    return orden.direccion === 'asc' ? r : -r;
  });
  return (
    <div className="ui mx-auto grid max-w-4xl gap-6">
      <CabeceraPagina
        titulo="Componentes"
        descripcion="Piezas de la interfaz nueva, con los colores del tema elegido."
        acciones={
          <Boton variante="primario">
            <Plus /> Nuevo
          </Boton>
        }
      />
      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>Botones</TarjetaTitulo>
          <TarjetaDescripcion>
            Una acción principal por pantalla; el resto, contorno.
          </TarjetaDescripcion>
        </TarjetaCabecera>
        <TarjetaContenido className="flex flex-wrap gap-2">
          <Boton variante="primario">Primario</Boton>
          <Boton>Contorno</Boton>
          <Boton variante="secundario">Secundario</Boton>
          <Boton variante="fantasma">Fantasma</Boton>
          <Boton variante="peligro">Anular</Boton>
          <Boton variante="enlace">Enlace</Boton>
          <Boton tamano="chico">Chico</Boton>
          <Boton disabled>Deshabilitado</Boton>
        </TarjetaContenido>
      </Tarjeta>
      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>Campos</TarjetaTitulo>
        </TarjetaCabecera>
        <TarjetaContenido className="grid gap-4 sm:grid-cols-2">
          <CampoFormulario etiqueta="Razón social" ayuda="Como figura en el SII.">
            {(p) => <Entrada {...p} placeholder="Empresa de Prueba SpA" />}
          </CampoFormulario>
          <CampoFormulario etiqueta="RUT" error="RUT inválido">
            {(p) => <Entrada {...p} defaultValue="76000000-1" />}
          </CampoFormulario>
          <CampoFormulario etiqueta="Forma de pago">
            {(p) => (
              <Selector {...p} defaultValue="1">
                <option value="1">Contado</option>
                <option value="2">Crédito</option>
              </Selector>
            )}
          </CampoFormulario>
          <CampoFormulario etiqueta="Observaciones">{(p) => <AreaTexto {...p} />}</CampoFormulario>
        </TarjetaContenido>
        <TarjetaPie className="justify-end">
          <Boton>Cancelar</Boton>
          <Boton variante="primario">Guardar</Boton>
        </TarjetaPie>
      </Tarjeta>
      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>Insignias</TarjetaTitulo>
          <TarjetaDescripcion>Estados de un documento ante el SII.</TarjetaDescripcion>
        </TarjetaCabecera>
        <TarjetaContenido className="flex flex-wrap gap-2">
          {(Object.keys(ESTADOS) as EstadoDte[]).map((e) => (
            <EstadoSii key={e} estado={e} />
          ))}
          <Insignia tono="info">Informativa</Insignia>
        </TarjetaContenido>
      </Tarjeta>
      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>Ventanas, avisos y selectores</TarjetaTitulo>
          <TarjetaDescripcion>
            La confirmación reemplaza a la del navegador; el aviso se va solo.
          </TarjetaDescripcion>
        </TarjetaCabecera>
        <TarjetaContenido className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Boton onClick={() => setVentana(true)}>Abrir ventana</Boton>
            <Boton onClick={() => setPanel(true)}>
              <PanelRight /> Panel lateral
            </Boton>
            <Boton
              variante="peligro"
              onClick={async () => {
                const si = await confirmar({
                  titulo: '¿Anular este documento?',
                  descripcion: 'Se emitirá una nota de crédito por el total.',
                  confirmar: 'Anular',
                  peligro: true,
                });
                avisar(si ? 'Confirmado' : 'Cancelado');
              }}
            >
              Confirmación
            </Boton>
            <Boton onClick={() => avisar.success('Documento guardado')}>Aviso</Boton>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectorFecha valor={fecha} alCambiar={setFecha} />
            <Combobox
              valor={cliente}
              alCambiar={setCliente}
              placeholder="Elegir cliente"
              buscar="Buscar por nombre o RUT"
              opciones={[
                { valor: 'a', etiqueta: 'Cliente de Prueba Ltda', detalle: '77.777.777-7' },
                { valor: 'b', etiqueta: 'Proveedor de Prueba S.A.', detalle: '96.543.210-8' },
                { valor: 'c', etiqueta: 'Empresa de Prueba SpA', detalle: '76.000.000-0' },
              ]}
            />
          </div>
        </TarjetaContenido>
      </Tarjeta>
      <Ventana
        abierta={ventana}
        alCambiar={setVentana}
        titulo="Ventana"
        descripcion="Atrapa el foco y se cierra con Esc."
        pie={
          <>
            <Boton onClick={() => setVentana(false)}>Cancelar</Boton>
            <Boton variante="primario" onClick={() => setVentana(false)}>
              Aceptar
            </Boton>
          </>
        }
      />
      <PanelLateral abierto={panel} alCambiar={setPanel} lado="derecha" titulo="Panel lateral">
        <div className="p-6 text-sm">Detalle de un registro sin salir de la lista.</div>
      </PanelLateral>
      <Tarjeta>
        <TarjetaCabecera>
          <TarjetaTitulo>Tabla de datos</TarjetaTitulo>
          <TarjetaDescripcion>
            Orden por columna, columnas a elección, selección en lote y menú por fila; en el
            teléfono cada fila es una tarjeta.
          </TarjetaDescripcion>
        </TarjetaCabecera>
        <TarjetaContenido>
          <TablaDatos
            clave="guia"
            columnas={COLUMNAS_EJEMPLO}
            filas={filasOrdenadas}
            idDe={(f) => f.id}
            etiquetaDe={(f) => `folio ${f.folio}`}
            orden={orden.orden}
            direccion={orden.direccion}
            alOrdenar={(o) => setOrden(siguienteOrden(orden, o))}
            seleccion={seleccion}
            alSeleccionar={setSeleccion}
            accionesSeleccion={(ids) => (
              <Boton
                tamano="chico"
                onClick={() => avisar.success(`${ids.length} enviados por correo`)}
              >
                Enviar por correo
              </Boton>
            )}
            accionesFila={(f) => [
              { texto: 'Ver documento', alElegir: () => avisar.info(`Folio ${f.folio}`) },
              { texto: 'Anular', peligro: true, alElegir: () => avisar.error('Sólo un ejemplo') },
            ]}
            filtros={<Entrada type="search" placeholder="Buscar…" className="max-w-xs" />}
          />
        </TarjetaContenido>
      </Tarjeta>
      <EstadoVacio
        icono={FileText}
        titulo="Aún no hay cotizaciones"
        descripcion="Las cotizaciones que crees aparecerán aquí, listas para facturar."
        accion={
          <Boton variante="primario">
            <Plus /> Nueva cotización
          </Boton>
        }
      />
    </div>
  );
}
