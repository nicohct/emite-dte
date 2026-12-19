/**
 * Prepara un logo para la plantilla: el servidor acepta un data URL PNG, JPG o SVG de hasta
 * ~400 KB. Una imagen de mapa de bits de cualquier formato que el navegador lea (PNG, JPG, WebP,
 * GIF, BMP) se reduce aquí al tamaño en que se imprime, así que un logo bajado de un sitio web,
 * grande o en WebP, también sirve.
 */

/** El logo se imprime en a lo más 60 × 22 mm: a 300 ppp son ~710 × 260 px. */
const ANCHO_MAX = 720;
const ALTO_MAX = 270;
/** El esquema del servidor admite 400 000 caracteres de data URL. */
export const LARGO_MAX_DATA_URL = 400_000;

export class LogoInvalido extends Error {}

function comoDataUrl(f: Blob): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result));
    lector.onerror = () => rechazar(new LogoInvalido('No se pudo leer el archivo'));
    lector.readAsDataURL(f);
  });
}

/** Ancho y alto finales, sin agrandar y sin deformar. */
export function medidasReducidas(ancho: number, alto: number): { ancho: number; alto: number } {
  const escala = Math.min(1, ANCHO_MAX / ancho, ALTO_MAX / alto);
  return {
    ancho: Math.max(1, Math.round(ancho * escala)),
    alto: Math.max(1, Math.round(alto * escala)),
  };
}

export async function prepararLogo(f: File): Promise<string> {
  if (f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)) {
    const url = await comoDataUrl(new Blob([await f.arrayBuffer()], { type: 'image/svg+xml' }));
    if (url.length > LARGO_MAX_DATA_URL) {
      throw new LogoInvalido(
        `El SVG pesa ${Math.round(f.size / 1000)} KB; el máximo es unos 300 KB. Expórtelo como PNG.`,
      );
    }
    return url;
  }

  let imagen: ImageBitmap;
  try {
    imagen = await createImageBitmap(f);
  } catch {
    throw new LogoInvalido('No se pudo leer la imagen: use PNG, JPG, WebP o SVG.');
  }
  const { ancho, alto } = medidasReducidas(imagen.width, imagen.height);
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d');
  if (!ctx) throw new LogoInvalido('El navegador no permite procesar la imagen');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(imagen, 0, 0, ancho, alto);
  imagen.close();

  // PNG conserva la transparencia; si aun así pesa demasiado (una foto), JPG sobre blanco.
  const png = lienzo.toDataURL('image/png');
  if (png.length <= LARGO_MAX_DATA_URL) return png;
  const blanco = document.createElement('canvas');
  blanco.width = ancho;
  blanco.height = alto;
  const ctxBlanco = blanco.getContext('2d')!;
  ctxBlanco.fillStyle = '#fff';
  ctxBlanco.fillRect(0, 0, ancho, alto);
  ctxBlanco.drawImage(lienzo, 0, 0);
  for (const calidad of [0.9, 0.75, 0.6]) {
    const jpg = blanco.toDataURL('image/jpeg', calidad);
    if (jpg.length <= LARGO_MAX_DATA_URL) return jpg;
  }
  throw new LogoInvalido('La imagen sigue siendo demasiado pesada incluso reducida');
}
