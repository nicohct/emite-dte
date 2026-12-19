import { devlas, type CertificadoLib } from './devlas';

export interface CertificadoCargado {
  /** Instancia de la librería; sólo la usa dte-core. */
  readonly lib: CertificadoLib;
  readonly rut: string;
  readonly nombre: string;
  readonly vigenteDesde: Date;
  readonly vigenteHasta: Date;
}

/** Carga un certificado PFX/P12 en memoria. La clave nunca se guarda. */
export function cargarCertificado(pfx: Buffer, clave: string): CertificadoCargado {
  const lib = new devlas.Certificado(pfx, clave);
  const datos = devlas.loadPfxFromBuffer(pfx, clave);
  return {
    lib,
    rut: lib.rut,
    nombre: lib.nombre,
    vigenteDesde: datos.notBefore,
    vigenteHasta: datos.notAfter,
  };
}

export function diasParaVencer(cert: CertificadoCargado, ahora: Date = new Date()): number {
  return Math.floor((cert.vigenteHasta.getTime() - ahora.getTime()) / 86_400_000);
}
