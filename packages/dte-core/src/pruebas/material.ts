import forge from 'node-forge';

/**
 * Material criptográfico SINTÉTICO generado en cada corrida: un certificado autofirmado y un CAF
 * con llave propia. El SII no los aceptaría (la firma del CAF no es del SII), pero sirven para
 * probar toda la cadena de construcción, timbre y firma sin tocar datos reales.
 */
export function certificadoSintetico(rut: string, nombre: string): { pfx: Buffer; clave: string } {
  const llaves = forge.pki.rsa.generateKeyPair({ bits: 2048, workers: -1 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = llaves.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2026-01-01T00:00:00Z');
  cert.validity.notAfter = new Date('2028-01-01T00:00:00Z');
  const sujeto = [
    { name: 'commonName', value: nombre },
    { name: 'countryName', value: 'CL' },
    { name: 'serialNumber', value: rut },
  ];
  cert.setSubject(sujeto);
  cert.setIssuer(sujeto);
  cert.sign(llaves.privateKey, forge.md.sha256.create());
  const clave = 'clave-de-prueba';
  const p12 = forge.pkcs12.toPkcs12Asn1(llaves.privateKey, [cert], clave, { algorithm: '3des' });
  const der = forge.asn1.toDer(p12).getBytes();
  return { pfx: Buffer.from(der, 'binary'), clave };
}

/** `idk` 100 es certificación (Maullin); otro valor imita un CAF de producción. */
export function cafSintetico(
  rut: string,
  tipo: number,
  desde: number,
  hasta: number,
  idk = 100,
): string {
  const llaves = forge.pki.rsa.generateKeyPair({ bits: 1024, workers: -1 });
  const m = Buffer.from(llaves.publicKey.n.toByteArray()).toString('base64');
  const e = Buffer.from(llaves.publicKey.e.toByteArray()).toString('base64');
  const privada = forge.pki.privateKeyToPem(llaves.privateKey);
  const publica = forge.pki.publicKeyToPem(llaves.publicKey);
  return `<?xml version="1.0"?>
<AUTORIZACION>
<CAF version="1.0">
<DA>
<RE>${rut}</RE>
<RS>EMPRESA DE PRUEBA SPA</RS>
<TD>${tipo}</TD>
<RNG><D>${desde}</D><H>${hasta}</H></RNG>
<FA>2026-01-15</FA>
<RSAPK><M>${m}</M><E>${e}</E></RSAPK>
<IDK>${idk}</IDK>
</DA>
<FRMA algoritmo="SHA1withRSA">firma-sintetica-no-valida-para-el-sii</FRMA>
</CAF>
<RSASK>${privada}</RSASK>
<RSAPUBK>${publica}</RSAPUBK>
</AUTORIZACION>`;
}
