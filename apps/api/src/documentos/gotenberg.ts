/** Conversión HTML → PDF con Gotenberg (Chromium). Papel carta 8.5x11 in, oficio 8.5x13 in. */
export async function htmlAPdf(
  gotenbergUrl: string,
  html: string,
  pagina: { papel: 'carta' | 'oficio'; margenMm: number },
): Promise<Buffer> {
  const margen = (pagina.margenMm / 25.4).toFixed(3);
  const form = new FormData();
  form.append('files', new Blob([html], { type: 'text/html' }), 'index.html');
  form.append('paperWidth', '8.5');
  form.append('paperHeight', pagina.papel === 'oficio' ? '13' : '11');
  form.append('marginTop', margen);
  form.append('marginBottom', margen);
  form.append('marginLeft', margen);
  form.append('marginRight', margen);
  form.append('printBackground', 'true');
  form.append('preferCssPageSize', 'false');

  const respuesta = await fetch(`${gotenbergUrl.replace(/\/$/, '')}/forms/chromium/convert/html`, {
    method: 'POST',
    body: form,
  });
  if (!respuesta.ok) {
    throw new Error(
      `Gotenberg respondió ${respuesta.status}: ${(await respuesta.text()).slice(0, 300)}`,
    );
  }
  return Buffer.from(await respuesta.arrayBuffer());
}

/** Une varios PDF en uno, en el orden dado (Gotenberg los ordena por nombre de archivo). */
export async function unirPdfs(gotenbergUrl: string, pdfs: Buffer[]): Promise<Buffer> {
  const form = new FormData();
  pdfs.forEach((pdf, i) =>
    form.append(
      'files',
      new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }),
      `${String(i + 1).padStart(3, '0')}.pdf`,
    ),
  );
  const respuesta = await fetch(`${gotenbergUrl.replace(/\/$/, '')}/forms/pdfengines/merge`, {
    method: 'POST',
    body: form,
  });
  if (!respuesta.ok) {
    throw new Error(
      `Gotenberg respondió ${respuesta.status}: ${(await respuesta.text()).slice(0, 300)}`,
    );
  }
  return Buffer.from(await respuesta.arrayBuffer());
}
