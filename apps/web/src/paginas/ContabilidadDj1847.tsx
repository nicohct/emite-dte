import { Download } from 'lucide-react';
import { useState } from 'react';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { hoyChile, pesos } from '../formato';
import { useCarga, useEmisor } from '../hooks';
import type { ReporteDj1847 } from '../tipos';
import { Boton } from '../ui/boton';
import { CampoFormulario, Entrada } from '../ui/campo';

/**
 * Reporte de la DJ 1847 (ADR-035): el balance de 8 columnas del año con los códigos del
 * clasificador SII, listo para revisar y presentar en el SII. El sistema no presenta la declaración.
 */
export function Dj1847() {
  const { emisor } = useEmisor();
  const hoy = hoyChile();
  // Hasta abril se declara el año anterior; después, se prepara el que está en curso.
  const porOmision = Number(hoy.slice(0, 4)) - (Number(hoy.slice(5, 7)) <= 4 ? 1 : 0);
  const [anio, setAnio] = useState(porOmision);
  const valido = anio >= 2000 && anio <= 2100;
  const reporte = useCarga(
    () =>
      valido
        ? get<ReporteDj1847>(`/contabilidad/dj1847?emisorId=${emisor.id}&anio=${anio}`)
        : Promise.resolve(undefined),
    [emisor.id, anio],
  );
  const r = reporte.datos;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <CampoFormulario
          etiqueta="Año comercial"
          ayuda={`Se declara en el año tributario ${anio + 1}`}
        >
          {(p) => (
            <Entrada
              {...p}
              type="number"
              className="w-28"
              value={anio}
              onChange={(e) => setAnio(Number(e.target.value))}
            />
          )}
        </CampoFormulario>
        <Boton variante="contorno" asChild>
          <a
            href={
              valido
                ? `/api/v1/contabilidad/dj1847/exportar?emisorId=${emisor.id}&anio=${anio}`
                : undefined
            }
            aria-disabled={!valido}
          >
            <Download /> Excel
          </a>
        </Boton>
      </div>
      <Aviso>{reporte.error}</Aviso>
      {reporte.cargando && !r && <Cargando />}
      {r && (
        <>
          <Aviso tipo="info">
            {r.obligatoria
              ? 'La empresa está en el régimen semi integrado: presenta la DJ 1847 en el SII. Aquí queda preparada para revisarla y cargarla.'
              : r.regimen
                ? 'En este régimen la DJ 1847 no se presenta. El reporte sirve de referencia por si cambia.'
                : 'Indique el régimen tributario en el plan de cuentas para saber si la empresa presenta la DJ 1847.'}
          </Aviso>
          {r.filas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay asientos en {anio}. Contabilice el año desde la pestaña Asientos.
            </p>
          ) : r.listo ? (
            <Aviso tipo="ok">
              Todas las cuentas tienen su código SII y el balance cuadra: la DJ 1847 de {anio} está
              lista para revisar y presentar.
            </Aviso>
          ) : (
            <Aviso tipo="alerta">
              {!r.cuadra && 'El balance no cuadra: revise los asientos del año. '}
              {r.faltantes.length > 0 &&
                `${r.faltantes.length} cuenta(s) con movimientos necesitan un código SII o un concepto antes de declarar. Se completan en el plan de cuentas, vista Contador.`}
            </Aviso>
          )}
          {r.faltantes.length > 0 && (
            <ul className="ml-4 list-disc text-sm">
              {r.faltantes.map((f) => (
                <li key={f.id}>
                  {f.codigo} {f.nombre}: {f.motivo}
                </li>
              ))}
            </ul>
          )}
          {r.porCodigoSii.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-1 pr-2">Código SII</th>
                    <th className="py-1 pr-2">Nombre</th>
                    <th className="py-1 pr-2 text-right">Saldo deudor</th>
                    <th className="py-1 text-right">Saldo acreedor</th>
                  </tr>
                </thead>
                <tbody>
                  {r.porCodigoSii.map((t) => (
                    <tr key={t.codigoSii} className="border-b">
                      <td className="py-1 pr-2 font-mono text-xs">{t.codigoSii}</td>
                      <td className="py-1 pr-2">{t.nombre}</td>
                      <td className="py-1 pr-2 text-right">{t.deudor ? pesos(t.deudor) : ''}</td>
                      <td className="py-1 text-right">{t.acreedor ? pesos(t.acreedor) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {r.filas.length > 0 && (
            <p className="text-xs text-muted-foreground">
              El Excel trae además el balance de 8 columnas cuenta por cuenta, con su código del
              clasificador y su concepto.
            </p>
          )}
        </>
      )}
    </div>
  );
}
