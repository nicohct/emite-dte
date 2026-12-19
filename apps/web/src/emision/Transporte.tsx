import { Campo } from '../componentes';
import { MARCAS_SIN_DATO, type TransporteForm } from './modelo';

type Marca = (typeof MARCAS_SIN_DATO)[number];
const esMarca = (v: string): v is Marca => (MARCAS_SIN_DATO as readonly string[]).includes(v);

/**
 * Un dato del traslado que, si no se conoce al emitir, se informa como «Diferido» (se completará
 * después) o «Sin Dato» (no se informará en este documento), según la Res. Ex. SII 144/2026.
 */
function DatoConMarca({
  etiqueta,
  valor,
  onChange,
  tipo = 'text',
  max,
  placeholder,
  ancho,
}: {
  etiqueta: string;
  valor: string;
  onChange: (v: string) => void;
  tipo?: 'text' | 'date';
  max?: number;
  placeholder?: string;
  ancho?: 'corto' | 'medio' | 'largo';
}) {
  const marca = esMarca(valor) ? valor : '';
  return (
    <Campo etiqueta={etiqueta} ancho={ancho}>
      <div className="fila apretada">
        {marca ? (
          <input value={marca} disabled aria-label={etiqueta} />
        ) : (
          <input
            type={tipo}
            value={valor}
            maxLength={max}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
        <select
          aria-label={`${etiqueta}: conocido o no`}
          value={marca}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Dato</option>
          {MARCAS_SIN_DATO.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
    </Campo>
  );
}

/**
 * Datos del traslado de bienes (Res. Ex. SII N° 144 de 2026, vigente desde el 1-11-2026): origen
 * (la dirección del emisor), destino, chofer, transportista, patentes y fechas.
 */
export function SeccionTransporte({
  valor,
  onChange,
  rutEmisor,
  destinoCliente,
}: {
  valor: TransporteForm;
  onChange: (cambio: Partial<TransporteForm>) => void;
  /** Para «Flota propia»: el transportista es el emisor. */
  rutEmisor?: string;
  /** Dirección del cliente, que es el destino si no se indica otro. */
  destinoCliente?: string;
}) {
  return (
    <div className="pila">
      <h3>Transporte</h3>
      <p className="tenue">
        Exigido por la Res. Ex. SII N° 144 de 2026. Si al emitir no conoce un dato del vehículo, del
        chofer o la fecha de salida, márquelo «Diferido» o «Sin Dato».
      </p>
      <div className="fila">
        <DatoConMarca
          etiqueta="Patente vehículo"
          valor={valor.patente}
          onChange={(patente) => onChange({ patente })}
          max={8}
          placeholder="ABCD12"
          ancho="corto"
        />
        <Campo etiqueta="Patente carro o remolque" ancho="corto">
          <input
            value={valor.patenteCarro}
            maxLength={8}
            onChange={(e) => onChange({ patenteCarro: e.target.value })}
          />
        </Campo>
        <DatoConMarca
          etiqueta="RUT transportista"
          valor={valor.rutTransportista}
          onChange={(rutTransportista) => onChange({ rutTransportista })}
          placeholder="76000000-0"
          ancho="medio"
        />
        {rutEmisor && valor.rutTransportista !== rutEmisor && (
          <button type="button" onClick={() => onChange({ rutTransportista: rutEmisor })}>
            Flota propia
          </button>
        )}
      </div>
      <div className="fila">
        <DatoConMarca
          etiqueta="RUT chofer"
          valor={valor.rutChofer}
          onChange={(rutChofer) => onChange({ rutChofer })}
          placeholder="11111111-1"
          ancho="medio"
        />
        <DatoConMarca
          etiqueta="Nombre chofer"
          valor={valor.nombreChofer}
          onChange={(nombreChofer) => onChange({ nombreChofer })}
          max={30}
          ancho="largo"
        />
      </div>
      <div className="fila">
        <DatoConMarca
          etiqueta="Fecha de salida"
          valor={valor.fechaSalida}
          onChange={(fechaSalida) => onChange({ fechaSalida })}
          tipo="date"
          ancho="medio"
        />
        <Campo etiqueta="Hora de salida" ancho="corto" ayuda="Opcional">
          <input
            type="time"
            value={valor.horaSalida}
            onChange={(e) => onChange({ horaSalida: e.target.value })}
          />
        </Campo>
        <Campo etiqueta="Fecha de llegada" ancho="corto" ayuda="Si dura más de un día">
          <input
            type="date"
            value={valor.fechaLlegada}
            min={esMarca(valor.fechaSalida) ? undefined : valor.fechaSalida}
            onChange={(e) => onChange({ fechaLlegada: e.target.value })}
          />
        </Campo>
      </div>
      <div className="fila">
        <Campo
          etiqueta="Destino: dirección"
          ancho="largo"
          ayuda={destinoCliente ? `Vacío: ${destinoCliente}` : 'Vacío: la dirección del cliente'}
        >
          <input
            value={valor.direccionDestino}
            maxLength={70}
            onChange={(e) => onChange({ direccionDestino: e.target.value })}
          />
        </Campo>
        <Campo etiqueta="Comuna destino" ancho="corto">
          <input
            value={valor.comunaDestino}
            maxLength={20}
            onChange={(e) => onChange({ comunaDestino: e.target.value })}
          />
        </Campo>
        <Campo etiqueta="Ciudad destino" ancho="corto">
          <input
            value={valor.ciudadDestino}
            maxLength={20}
            onChange={(e) => onChange({ ciudadDestino: e.target.value })}
          />
        </Campo>
      </div>
    </div>
  );
}
