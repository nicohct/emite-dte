import { describe, expect, it } from 'vitest';
import { vistaDesdeXml } from './vista-dte';

const XML = `<?xml version="1.0" encoding="ISO-8859-1"?>
<DTE version="1.0"><Documento ID="DTE_T33F16"><Encabezado>
<IdDoc><TipoDTE>33</TipoDTE><Folio>16</Folio><FchEmis>2026-10-20</FchEmis><FmaPago>2</FmaPago><FchVenc>2026-11-19</FchVenc></IdDoc>
<Emisor><RUTEmisor>76000000-0</RUTEmisor><RznSoc>EMPRESA DE PRUEBA SPA</RznSoc><GiroEmis>PRUEBAS</GiroEmis><Telefono>900000000</Telefono><CorreoEmisor>dte@ejemplo.test</CorreoEmisor><Acteco>469000</Acteco><DirOrigen>CALLE FALSA 123</DirOrigen><CmnaOrigen>Santiago</CmnaOrigen><CiudadOrigen>Santiago</CiudadOrigen></Emisor>
<Receptor><RUTRecep>60803000-K</RUTRecep><RznSocRecep>SERVICIO DE IMPUESTOS INTERNOS</RznSocRecep><GiroRecep>GOBIERNO</GiroRecep><DirRecep>TEATINOS 120</DirRecep><CmnaRecep>Santiago</CmnaRecep></Receptor>
<Totales><MntNeto>3000</MntNeto><MntExe>500</MntExe><TasaIVA>19</TasaIVA><IVA>570</IVA><MntTotal>4070</MntTotal></Totales></Encabezado>
<Detalle><NroLinDet>1</NroLinDet><CdgItem><TpoCodigo>INT1</TpoCodigo><VlrCodigo>SRV-01</VlrCodigo></CdgItem><NmbItem>Prueba por API</NmbItem><DscItem>Flujo completo</DscItem><QtyItem>2</QtyItem><UnmdItem>UN</UnmdItem><PrcItem>1500</PrcItem><MontoItem>3000</MontoItem></Detalle>
<Detalle><NroLinDet>2</NroLinDet><IndExe>1</IndExe><NmbItem>Servicio exento</NmbItem><QtyItem>1</QtyItem><PrcItem>500</PrcItem><MontoItem>500</MontoItem></Detalle>
<Referencia><NroLinRef>1</NroLinRef><TpoDocRef>801</TpoDocRef><FolioRef>OC-TEST-1</FolioRef><FchRef>2026-10-20</FchRef><RazonRef>Orden de compra de prueba</RazonRef></Referencia>
<TED version="1.0"><DD><RE>76000000-0</RE><TD>33</TD><F>16</F></DD><FRMT algoritmo="SHA1withRSA">abc=</FRMT></TED>
<TmstFirma>2026-10-20T16:46:07</TmstFirma></Documento></DTE>`;

describe('vistaDesdeXml', () => {
  const vista = vistaDesdeXml(XML);

  it('lee encabezado, emisor y receptor con formato de impresión', () => {
    expect(vista).toMatchObject({
      tipo: 33,
      titulo: 'FACTURA ELECTRÓNICA',
      folio: 16,
      fechaEmision: '20-10-2026',
      fechaEmisionLarga: '20 de octubre de 2026',
      fechaVencimiento: '19-11-2026',
      formaPago: 'Crédito',
      esGuia: false,
      emisor: {
        rutConPuntos: '76.000.000-0',
        razonSocial: 'EMPRESA DE PRUEBA SPA',
        telefono: '900000000',
      },
      receptor: { rutConPuntos: '60.803.000-K', giro: 'GOBIERNO', comuna: 'Santiago' },
    });
  });

  it('formatea ítems, referencias y totales en pesos chilenos', () => {
    expect(vista.items).toHaveLength(2);
    expect(vista.items[0]).toMatchObject({
      codigo: 'SRV-01',
      nombre: 'Prueba por API',
      descripcion: 'Flujo completo',
      cantidad: '2',
      unidad: 'UN',
      precioUnitario: '$ 1.500',
      monto: '$ 3.000',
      exento: false,
    });
    expect(vista.items[1]).toMatchObject({ exento: true, monto: '$ 500' });
    expect(vista.referencias[0]).toMatchObject({
      tipoDocumentoNombre: 'Orden de compra',
      folio: 'OC-TEST-1',
      fecha: '20-10-2026',
    });
    expect(vista.totales).toEqual({
      neto: '$ 3.000',
      exento: '$ 500',
      tasaIva: '19%',
      iva: '$ 570',
      total: '$ 4.070',
      totalNumero: 4070,
      totalEnLetras: 'Cuatro mil setenta pesos',
    });
  });

  it('conserva el bloque TED íntegro para el PDF417', () => {
    expect(vista.ted.startsWith('<TED version="1.0"><DD>')).toBe(true);
    expect(vista.ted.endsWith('</TED>')).toBe(true);
  });
});
