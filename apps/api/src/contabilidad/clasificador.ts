/**
 * Clasificador de cuentas del SII para las declaraciones juradas 1847 (balance de 8 columnas) y 1926
 * (renta líquida imponible), secciones I y II, y los códigos de concepto de las cuentas de resultado.
 *
 * Fuente: «Anexo único para las Declaraciones Juradas (DJ) N°1847 y 1926», anexo 1 de la Res. Ex.
 * SII N°101 de 2017 (sii.cl/normativa_legislacion/resoluciones/2017/reso101_anexo1.pdf). Los códigos
 * de concepto son los de las instrucciones de la DJ 1847 del año tributario 2026. La Res. Ex. 123 de
 * 2020 reemplazó a la 101 y sus anexos no están publicados aparte; las instrucciones AT 2026 siguen
 * remitiendo a este anexo y sus ejemplos coinciden con él (ADR-035). Errores del original que se
 * conservan: 1.03.10.00 aparece dos veces (Chile y extranjero, aquí en una sola fila) y 1.02.27.00 y
 * 1.02.28.00 tienen el mismo nombre.
 *
 * La empresa no cambia estos códigos: sólo elige a cuál asocia cada cuenta suya. Si su plan es más
 * detallado, el código se repite (Caja y Banco van ambos a 1.01.01.00).
 */

export interface CodigoClasificador {
  codigo: string;
  nombre: string;
}

/** Secciones I (balance) y II (resultados), en el orden del anexo. */
export const CLASIFICADOR_SII: readonly CodigoClasificador[] = [
  { codigo: '1.00.00.00', nombre: 'ACTIVOS' },
  { codigo: '1.01.00.00', nombre: 'ACTIVOS CORRIENTES' },
  { codigo: '1.01.01.00', nombre: 'Disponible' },
  { codigo: '1.01.03.00', nombre: 'Depósitos a plazo' },
  { codigo: '1.01.05.00', nombre: 'Valores negociables' },
  { codigo: '1.01.07.00', nombre: 'Instrumentos derivados' },
  { codigo: '1.01.09.00', nombre: 'Pactos Retrocompra- Retroventa' },
  { codigo: '1.01.15.00', nombre: 'Inversiones en el Exterior' },
  { codigo: '1.01.20.00', nombre: 'Deudores por venta, neto (excluye deudores por leasing)' },
  { codigo: '1.01.21.00', nombre: 'Deudores por Leasing' },
  { codigo: '1.01.25.00', nombre: 'Documentos por cobrar' },
  { codigo: '1.01.30.00', nombre: 'Deudores varios' },
  {
    codigo: '1.01.40.00',
    nombre:
      'Documentos y cuentas por cobrar empresas relacionadas situadas en Chile (cuenta corriente mercantil)',
  },
  {
    codigo: '1.01.41.00',
    nombre:
      'Documentos y cuentas por cobrar empresas relacionadas situadas en el Extranjero (cuenta corriente mercantil)',
  },
  { codigo: '1.01.50.00', nombre: 'Existencias, neto' },
  { codigo: '1.01.51.00', nombre: 'Activos Biológicos, neto' },
  { codigo: '1.01.55.00', nombre: 'Existencias en Tránsito' },
  { codigo: '1.01.59.00', nombre: 'IVA Crédito Fiscal' },
  { codigo: '1.01.60.00', nombre: 'Impuestos por recuperar' },
  { codigo: '1.01.61.00', nombre: 'Créditos por Donaciones' },
  { codigo: '1.01.62.00', nombre: 'Otros Créditos por recuperar' },
  { codigo: '1.01.70.00', nombre: 'Bienes entregados en leasing' },
  { codigo: '1.01.99.00', nombre: 'Otros activos corrientes' },
  { codigo: '1.02.00.00', nombre: 'ACTIVOS NO CORRIENTES' },
  {
    codigo: '1.02.10.00',
    nombre: 'Propiedad Planta y Equipos y Otros (excepto bienes entregados en Leasing)',
  },
  { codigo: '1.02.11.00', nombre: 'Terrenos' },
  { codigo: '1.02.12.00', nombre: 'Construcción y obras de infraestructura' },
  { codigo: '1.02.13.00', nombre: 'Maquinarias y equipos' },
  { codigo: '1.02.14.00', nombre: 'Muebles y utiles' },
  { codigo: '1.02.15.00', nombre: 'Equipos Computacionales y similares' },
  { codigo: '1.02.16.00', nombre: 'Automóviles' },
  { codigo: '1.02.17.00', nombre: 'Vehículos' },
  { codigo: '1.02.18.00', nombre: 'Barcos y Aviones' },
  { codigo: '1.02.19.00', nombre: 'Propiedades de Inversion' },
  { codigo: '1.02.25.00', nombre: 'Software' },
  { codigo: '1.02.26.00', nombre: 'Concesiones' },
  { codigo: '1.02.27.00', nombre: 'Obras en Ejecución' },
  { codigo: '1.02.28.00', nombre: 'Obras en Ejecución' },
  { codigo: '1.02.30.00', nombre: 'Activos en Leasing' },
  {
    codigo: '1.02.90.00',
    nombre: 'Depreciación Acumulada (excepto Automoviles y Activos en Leasing)',
  },
  { codigo: '1.02.92.00', nombre: 'Depreciación Acumulada Automóviles' },
  { codigo: '1.02.95.00', nombre: 'Depreciación Acumulada Activos en Leasing' },
  { codigo: '1.02.99.00', nombre: 'Otros Bienes Propiedad Planta y Equipo' },
  { codigo: '1.03.00.00', nombre: 'OTROS ACTIVOS NO CORRIENTES' },
  { codigo: '1.03.01.00', nombre: 'Inversiones en empresas relacionadas' },
  { codigo: '1.03.03.00', nombre: 'Menor valor de inversiones (Plusvalias, Goodwill)' },
  { codigo: '1.03.04.00', nombre: 'Mayor valor de inversiones (Minusvalias, Badwill)' },
  { codigo: '1.03.05.00', nombre: 'Cuenta Particular Socio' },
  { codigo: '1.03.10.00', nombre: 'Inversiones en otras sociedades en Chile o en el extranjero' },
  { codigo: '1.03.15.00', nombre: 'Cuenta en participacion' },
  { codigo: '1.03.16.00', nombre: 'Inversion en Agencias' },
  { codigo: '1.03.20.00', nombre: 'Deudores a largo plazo' },
  { codigo: '1.03.24.00', nombre: 'Anticipo y préstamos a los empleados' },
  { codigo: '1.03.25.00', nombre: 'Anticipo a proveedores' },
  { codigo: '1.03.30.00', nombre: 'Gastos pagados por anticipado' },
  { codigo: '1.03.31.00', nombre: 'Gastos de Investigación y Desarrollo' },
  { codigo: '1.03.32.00', nombre: 'Gastos Diferidos' },
  { codigo: '1.03.33.00', nombre: 'Menor Valor en Colocacion de bonos' },
  { codigo: '1.03.40.00', nombre: 'Intereses Diferidos por Leasing' },
  { codigo: '1.03.41.00', nombre: 'Otros Intereses Diferidos' },
  { codigo: '1.03.45.00', nombre: 'Garantias' },
  { codigo: '1.03.50.00', nombre: 'Impuestos diferidos' },
  { codigo: '1.03.60.00', nombre: 'Intangibles distintos a la Plusvalia (neto)' },
  { codigo: '1.03.70.00', nombre: 'Posicion de Cambio' },
  { codigo: '1.03.71.00', nombre: 'Intereses Suspendidos' },
  { codigo: '1.03.98.00', nombre: 'Cuentas de Orden de Activos' },
  { codigo: '1.03.99.00', nombre: 'Otros Activos No Corrientes' },
  { codigo: '2.00.00.00', nombre: 'PASIVOS' },
  { codigo: '2.01.00.00', nombre: 'PASIVOS CORRIENTES' },
  { codigo: '2.01.01.00', nombre: 'Obligaciones con bancos e instituciones financieras' },
  { codigo: '2.01.03.00', nombre: 'Obligaciones con el público (Bonos Emitidos)' },
  { codigo: '2.01.04.00', nombre: 'Obligaciones por Leasing' },
  { codigo: '2.01.07.00', nombre: 'Instrumentos derivados' },
  { codigo: '2.01.08.00', nombre: 'Fondo Opcion de Compra por Pagar (Leasing)' },
  { codigo: '2.01.10.00', nombre: 'Cuentas por pagar' },
  { codigo: '2.01.11.00', nombre: 'Proveedores por Pagar' },
  { codigo: '2.01.12.00', nombre: 'Acreedores varios' },
  { codigo: '2.01.14.00', nombre: 'Documentos por pagar' },
  { codigo: '2.01.20.00', nombre: 'Dividendos por pagar' },
  {
    codigo: '2.01.40.00',
    nombre:
      'Documentos y cuentas por pagar empresas relacionadas situadas en Chile (cuenta corriente mercantil)',
  },
  {
    codigo: '2.01.41.00',
    nombre:
      'Documentos y cuentas por pagar empresas relacionadas situadas en el Extranjero (cuenta corriente mercantil)',
  },
  { codigo: '2.01.50.00', nombre: 'Provision de Indemnización' },
  {
    codigo: '2.01.51.00',
    nombre: 'Provisiones por Vacaciones, por Bonos y por otros Beneficios a los Empleados',
  },
  { codigo: '2.01.54.00', nombre: 'Otras Provisiones' },
  { codigo: '2.01.55.00', nombre: 'Retenciones por Pagar' },
  { codigo: '2.01.59.00', nombre: 'IVA Débito Fiscal' },
  { codigo: '2.01.60.00', nombre: 'Impuesto a la renta por Pagar' },
  { codigo: '2.01.61.00', nombre: 'Otros Impuestos por Pagar' },
  { codigo: '2.01.62.00', nombre: 'Ingresos percibidos por adelantado' },
  { codigo: '2.01.70.00', nombre: 'Anticipo de Clientes' },
  { codigo: '2.01.99.00', nombre: 'Otros pasivos Corrientes' },
  { codigo: '2.02.00.00', nombre: 'PASIVOS NO CORRIENTES' },
  { codigo: '2.02.01.00', nombre: 'Obligaciones con bancos e instituciones financieras' },
  { codigo: '2.02.02.00', nombre: 'Obligaciones con el público (Bonos Emitidos)' },
  { codigo: '2.02.03.00', nombre: 'Documentos por pagar largo plazo' },
  { codigo: '2.02.04.00', nombre: 'Acreedores varios largo plazo' },
  { codigo: '2.02.06.00', nombre: 'Provisiones' },
  { codigo: '2.02.07.00', nombre: 'Impuestos diferidos' },
  { codigo: '2.02.98.00', nombre: 'Cuentas de Orden de Pasivos' },
  { codigo: '2.02.99.00', nombre: 'Otros pasivos NO Corrientes' },
  { codigo: '2.03.00.00', nombre: 'PATRIMONIO' },
  { codigo: '2.03.01.00', nombre: 'Capital pagado' },
  { codigo: '2.03.02.00', nombre: 'Reserva revalorización capital' },
  { codigo: '2.03.03.00', nombre: 'Sobreprecio en venta de acciones propias' },
  { codigo: '2.03.04.00', nombre: 'Otras reservas' },
  { codigo: '2.03.05.00', nombre: 'Reservas futuros dividendos' },
  { codigo: '2.03.06.00', nombre: 'Utilidades acumuladas' },
  { codigo: '2.03.07.00', nombre: 'Pérdidas acumuladas' },
  { codigo: '2.03.08.00', nombre: 'Dividendos provisorios' },
  { codigo: '2.03.09.00', nombre: 'Cuenta Obligada Socio' },
  { codigo: '2.03.20.00', nombre: 'Reserva Ajuste IFRS por 1a Aplicación' },
  { codigo: '2.03.21.00', nombre: 'Reserva Ajuste IFRS' },
  {
    codigo: '2.03.30.00',
    nombre: 'Valor Mercado Intrumentos Derivados de Cobertura acogidos Ley 20.544',
  },
  {
    codigo: '2.03.31.00',
    nombre: 'Valor Mercado Intrumentos Derivados de Cobertura No acogidos Ley 20.544',
  },
  { codigo: '2.03.99.00', nombre: 'Otros ajustes patrimoniales' },
  { codigo: '3.01.00.00', nombre: 'Resultado De Explotacion' },
  { codigo: '3.01.01.00', nombre: 'Ingresos de explotación' },
  { codigo: '3.01.02.00', nombre: 'Costos de explotación' },
  { codigo: '3.01.03.00', nombre: 'Gastos de administración y ventas' },
  { codigo: '3.01.11.00', nombre: 'Ingresos de explotación con partes relacionadas del exterior' },
  { codigo: '3.01.12.00', nombre: 'Costos de explotación con relacionados del exterior' },
  {
    codigo: '3.01.13.00',
    nombre: 'Gastos de administración y ventas con relacionados del exterior',
  },
  { codigo: '3.02.00.00', nombre: 'Resultado Fuera De Explotacion' },
  { codigo: '3.02.01.00', nombre: 'Ingresos financieros' },
  { codigo: '3.02.02.00', nombre: 'Utilidad (pérdida) inversiones empresas relacionadas' },
  { codigo: '3.02.03.00', nombre: 'Otros ingresos fuera de la explotación' },
  { codigo: '3.02.06.00', nombre: 'Gastos financieros con empresas relacionadas' },
  { codigo: '3.02.07.00', nombre: 'Gastos financieros con empresas no relacionadas' },
  { codigo: '3.02.08.00', nombre: 'Resultado por Instrumentos Derivados' },
  { codigo: '3.02.11.00', nombre: 'Ingresos financieros con partes relacionadas del exterior' },
  { codigo: '3.02.16.00', nombre: 'Gastos financieros con partes relacionadas del exterior' },
  {
    codigo: '3.02.30.00',
    nombre: 'Intereses percibidos o devengado con partes relacionadas del exterior',
  },
  {
    codigo: '3.02.31.00',
    nombre: 'Intereses pagados o adeudados con partes relacionadas del exterior',
  },
  { codigo: '3.03.00.00', nombre: 'Resultados que no representan flujo de fondos' },
  { codigo: '3.03.01.00', nombre: 'Depreciacion' },
  { codigo: '3.03.02.00', nombre: 'Deterioros' },
  { codigo: '3.03.03.00', nombre: 'Amortización Intangibles distintos a las Plusvalias' },
  { codigo: '3.03.04.00', nombre: 'Amortización menor valor de inversiones (Goodwill)' },
  { codigo: '3.03.05.00', nombre: 'Amortización mayor valor de inversiones' },
  { codigo: '3.03.06.00', nombre: 'Castigos' },
  { codigo: '3.04.00.00', nombre: 'Ajustes a Valor de Mercado' },
  { codigo: '3.04.01.00', nombre: 'Valor Mercado Instrumentos Derivados acogidos Ley 20.544' },
  { codigo: '3.04.02.00', nombre: 'Valor Mercado Instrumentos Derivados NO acogidos Ley 20.544' },
  { codigo: '3.04.03.00', nombre: 'Ajuste Valor Mercado Existencias (VNR) y Activos Biologicos' },
  {
    codigo: '3.04.04.00',
    nombre:
      'Ajuste Valor Mercado Propiedad Planta y Equipo, Propiedad Inversion, Activos No Corrientes Mantenidos para la Venta',
  },
  { codigo: '3.04.05.00', nombre: 'Ajuste Valor Mercado Fondos Mutuos' },
  { codigo: '3.04.06.00', nombre: 'Ajuste Valor Mercado Valores Negociables' },
  { codigo: '3.04.07.00', nombre: 'Ajuste Valor Neto Realización' },
  { codigo: '3.04.99.00', nombre: 'Otros Ajustes a Valor Mercado' },
  { codigo: '3.05.00.00', nombre: 'Otros Resultados' },
  { codigo: '3.05.01.00', nombre: 'Resultado por la Enajenacion de Inversiones Permanentes' },
  {
    codigo: '3.05.02.00',
    nombre: 'Resultado por la Enajenacion de Inversiones en otras sociedades',
  },
  {
    codigo: '3.05.05.00',
    nombre: 'Resultado por la Enajenacion de Inversiones en Valores Negociables',
  },
  {
    codigo: '3.05.07.00',
    nombre:
      'Resultado por la Enajenacion Propiedad Planta y Equipos,Propiedad de Inversion y Activos no Corrientes mantenidos para la venta',
  },
  { codigo: '3.05.08.00', nombre: 'Resultado enajenación Activo Fijo' },
  { codigo: '3.05.10.00', nombre: 'Otros egresos fuera de la explotación' },
  { codigo: '3.05.11.00', nombre: 'Corrección monetaria' },
  { codigo: '3.05.12.00', nombre: 'Diferencias de cambio' },
  { codigo: '3.05.13.00', nombre: 'Donaciones' },
  { codigo: '3.05.15.00', nombre: 'Intereses,Multas y Reajustes' },
  { codigo: '3.05.16.00', nombre: 'Patentes Municipales' },
  { codigo: '3.05.17.00', nombre: 'Otros Impuestos' },
  { codigo: '3.06.00.00', nombre: 'Resultado Antes de Impuesto a la Renta' },
  { codigo: '3.06.01.00', nombre: 'Impuesto a La Renta' },
  { codigo: '3.06.02.00', nombre: 'Impuesto Diferido' },
];

export type GrupoConcepto = 'ingresos' | 'costo_directo' | 'gastos';

export interface ConceptoSii {
  codigo: number;
  grupo: GrupoConcepto;
  nombre: string;
}

/**
 * Columna «conceptos y/o partidas que componen el resultado financiero» de la DJ 1847: obligatoria en
 * las cuentas de resultado.
 */
export const CONCEPTOS_SII: readonly ConceptoSii[] = [
  { codigo: 1657, grupo: 'ingresos', nombre: 'Ingresos del giro percibidos o devengados' },
  { codigo: 1658, grupo: 'ingresos', nombre: 'Rentas de fuente extranjera' },
  { codigo: 1659, grupo: 'ingresos', nombre: 'Intereses percibidos o devengados' },
  { codigo: 1660, grupo: 'ingresos', nombre: 'Otros ingresos percibidos o devengados' },
  { codigo: 1661, grupo: 'costo_directo', nombre: 'Costo directo de los bienes y servicios' },
  { codigo: 1662, grupo: 'gastos', nombre: 'Remuneraciones' },
  { codigo: 1140, grupo: 'gastos', nombre: 'Arriendos' },
  { codigo: 1663, grupo: 'gastos', nombre: 'Depreciación financiera del ejercicio' },
  { codigo: 1664, grupo: 'gastos', nombre: 'Intereses pagados o adeudados' },
  { codigo: 1665, grupo: 'gastos', nombre: 'Gastos por donaciones' },
  { codigo: 1666, grupo: 'gastos', nombre: 'Otros gastos financieros' },
  {
    codigo: 1667,
    grupo: 'gastos',
    nombre: 'Gastos por inversión privada en investigación y desarrollo certificados por CORFO',
  },
  {
    codigo: 1668,
    grupo: 'gastos',
    nombre: 'Gastos por inversión privada en investigación y desarrollo no certificados por CORFO',
  },
  { codigo: 1141, grupo: 'gastos', nombre: 'Gastos por exigencias medio ambientales' },
  {
    codigo: 1142,
    grupo: 'gastos',
    nombre: 'Gasto por indemnización o compensación a clientes o usuarios',
  },
  {
    codigo: 1669,
    grupo: 'gastos',
    nombre: 'Costos y gastos necesarios para producir las rentas de fuente extranjera',
  },
  { codigo: 1670, grupo: 'gastos', nombre: 'Gastos por impuesto renta e impuesto diferido' },
  { codigo: 1671, grupo: 'gastos', nombre: 'Otros gastos deducidos de los ingresos brutos' },
];

const PORCODIGO = new Map(CLASIFICADOR_SII.map((c) => [c.codigo, c]));
const CONCEPTOS = new Map(CONCEPTOS_SII.map((c) => [c.codigo, c]));

export const codigoSii = (codigo: string) => PORCODIGO.get(codigo) ?? null;
export const conceptoSii = (codigo: number) => CONCEPTOS.get(codigo) ?? null;

/** 1.00.00.00 y 1.01.00.00 agrupan; las cuentas que reciben asientos van a un código de detalle. */
export const esCodigoDeGrupo = (codigo: string) => codigo.endsWith('.00.00');

/** Sección del clasificador según la clase de la cuenta: 1 activo, 2 pasivo y patrimonio, 3 resultados. */
export function seccionDeTipo(tipo: string): string {
  if (tipo === 'activo') return '1';
  if (tipo === 'pasivo' || tipo === 'patrimonio') return '2';
  return '3';
}
