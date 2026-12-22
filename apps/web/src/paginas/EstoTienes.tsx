import { Link } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, pesos } from '../formato';
import { nombreMes } from '../graficos';
import { useCarga, useEmisor } from '../hooks';
import type { ProyeccionCaja, ResultadoPeriodo, ResumenFinanzas } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Tarjeta, TarjetaContenido, TarjetaCabecera, TarjetaTitulo } from '../ui/tarjeta';
import { Cifra, ExportarContador } from './FlujoCaja';

/**
 * «Esto tienes»: en una pantalla, lo que te deben, lo que debes, la plata en
 * cuentas, el IVA que viene y cómo va el mes y el año.
 */
export function EstoTienes() {
  const { emisor } = useEmisor();
  const resumen = useCarga(
    () => get<ResumenFinanzas>(`/flujo/resumen?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const proyeccion = useCarga(
    () => get<ProyeccionCaja>(`/flujo/proyeccion?emisorId=${emisor.id}&semanas=8`),
    [emisor.id],
  );
  const r = resumen.datos;
  const p = proyeccion.datos;
  const minimo = p?.semanas.reduce((m, s) => (s.saldo < m.saldo ? s : m), p.semanas[0]!);

  return (
    <div className="ui mx-auto grid w-full max-w-5xl gap-4">
      <CabeceraPagina
        titulo="Esto tienes"
        descripcion={
          r
            ? `Al ${fecha(r.hoy)}, según lo registrado en la aplicación.`
            : 'Según lo registrado en la aplicación.'
        }
        acciones={
          <>
            <Boton asChild>
              <Link to="/flujo-caja">Flujo de caja</Link>
            </Boton>
            <ExportarContador />
          </>
        }
      />
      <Aviso>{resumen.error}</Aviso>
      {resumen.cargando && !r && <Cargando />}
      {r && (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <Cifra
              titulo="Te deben"
              valor={pesos(r.porCobrar.total)}
              detalle={
                r.porCobrar.vencido > 0
                  ? `${pesos(r.porCobrar.vencido)} vencido · ${r.porCobrar.documentos} doc.`
                  : `${r.porCobrar.documentos} doc., nada vencido`
              }
              alerta={r.porCobrar.vencido > 0}
              a="/cobros-pagos?vista=cobro"
            />
            <Cifra
              titulo="Debes"
              valor={pesos(r.porPagar.total)}
              detalle={
                r.porPagar.vencido > 0
                  ? `${pesos(r.porPagar.vencido)} vencido · ${r.porPagar.documentos} doc.`
                  : `${r.porPagar.documentos} doc., nada vencido`
              }
              alerta={r.porPagar.vencido > 0}
              a="/cobros-pagos?vista=pago"
            />
            <Cifra
              titulo="En cuentas"
              valor={pesos(r.saldoCuentas)}
              detalle={
                r.cuentas.length
                  ? r.cuentas.map((c) => `${c.nombre} ${pesos(c.saldo)}`).join(' · ')
                  : 'Sin cuentas registradas'
              }
              alerta={r.saldoCuentas < 0}
              a="/tesoreria"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Tarjeta>
              <TarjetaCabecera>
                <TarjetaTitulo>IVA</TarjetaTitulo>
              </TarjetaCabecera>
              <TarjetaContenido className="grid gap-2 text-sm">
                {r.iva.anterior && (
                  <p>
                    F29 de <span className="capitalize">{nombreMes(r.iva.anterior.periodo)}</span>:{' '}
                    <strong>{pesos(r.iva.anterior.aPagar)}</strong>, se paga hasta el{' '}
                    {fecha(r.iva.anterior.fechaPago)}.
                  </p>
                )}
                {r.iva.mes ? (
                  <p>
                    <span className="capitalize">{nombreMes(r.iva.mes.periodo)}</span> va en{' '}
                    <strong>{pesos(r.iva.mes.aPagar)}</strong> a pagar el{' '}
                    {fecha(r.iva.mes.fechaPago)}, con lo emitido y recibido hasta hoy.
                  </p>
                ) : (
                  <p className="text-muted-foreground">No se pudo calcular el IVA del mes.</p>
                )}
                <Link to="/registro" className="text-xs">
                  Ver el cálculo en el Registro de compras y ventas
                </Link>
              </TarjetaContenido>
            </Tarjeta>

            <Tarjeta>
              <TarjetaCabecera>
                <TarjetaTitulo>Próximas 8 semanas</TarjetaTitulo>
              </TarjetaCabecera>
              <TarjetaContenido className="grid gap-2 text-sm">
                {proyeccion.cargando && !p && <Cargando />}
                <Aviso>{proyeccion.error}</Aviso>
                {p && minimo && (
                  <>
                    <p>
                      Saldo proyectado en 8 semanas:{' '}
                      <strong>{pesos(p.semanas[p.semanas.length - 1]!.saldo)}</strong>.
                    </p>
                    <p className={minimo.saldo < 0 ? 'text-destructive' : undefined}>
                      Punto más bajo: {pesos(minimo.saldo)} la semana del {fecha(minimo.desde)}.
                    </p>
                    <Link to="/flujo-caja" className="text-xs">
                      Ver semana a semana
                    </Link>
                  </>
                )}
              </TarjetaContenido>
            </Tarjeta>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Resultado titulo="Este mes" r={r.resultado.mes} />
            <Resultado titulo={`En ${r.hoy.slice(0, 4)}`} r={r.resultado.anio} />
          </div>
          <p className="text-xs text-muted-foreground">
            El resultado es una referencia: ventas netas (con las notas de crédito restadas) menos
            compras netas y gastos sin factura, sin costo de ventas ni ajustes contables. El estado
            de resultados llega con la contabilidad.
          </p>
          {r.avisos.map((a) => (
            <Aviso key={a} tipo="alerta">
              {a}
            </Aviso>
          ))}
        </>
      )}
    </div>
  );
}

function Resultado({ titulo, r }: { titulo: string; r: ResultadoPeriodo }) {
  return (
    <Tarjeta>
      <TarjetaCabecera>
        <TarjetaTitulo>{titulo}</TarjetaTitulo>
      </TarjetaCabecera>
      <TarjetaContenido>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          <dt>Ventas netas</dt>
          <dd className="text-right tabular-nums">{pesos(r.ventas)}</dd>
          <dt>Compras netas</dt>
          <dd className="text-right tabular-nums">−{pesos(r.compras)}</dd>
          <dt>Gastos sin factura</dt>
          <dd className="text-right tabular-nums">−{pesos(r.gastos)}</dd>
          <dt className="border-t pt-1 font-medium">Resultado</dt>
          <dd
            className={`border-t pt-1 text-right font-semibold tabular-nums ${r.resultado < 0 ? 'text-destructive' : ''}`}
          >
            {pesos(r.resultado)}
          </dd>
        </dl>
      </TarjetaContenido>
    </Tarjeta>
  );
}
