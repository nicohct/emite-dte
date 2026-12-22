import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Cabeceras de seguridad. En todas las respuestas: no adivinar
 * el tipo de contenido, no mostrarse dentro de otro sitio, no mandar la URL a terceros y, con https,
 * HSTS. La CSP va sólo en la aplicación web (no en la API ni en el panel del conector, que trae la
 * suya); una ruta que ya fija su propia CSP (XML descargados) la reemplaza.
 */
export function cabecerasSeguridad(opciones: { https: boolean; csp: string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (opciones.https) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    if (!req.path.startsWith('/api/')) res.setHeader('Content-Security-Policy', opciones.csp);
    next();
  };
}

/** Hashes CSP de los `<script>` en línea del index.html (el que fija el tema antes de pintar). */
export function hashesScriptsEnLinea(html: string): string[] {
  const hashes: string[] = [];
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc\s*=/i.test(m[1] ?? '')) continue;
    hashes.push(
      `'sha256-${createHash('sha256')
        .update(m[2] ?? '', 'utf8')
        .digest('base64')}'`,
    );
  }
  return hashes;
}

/**
 * CSP de la web: todo del mismo origen. Estilos en línea permitidos (React usa `style`), imágenes
 * `data:` (logos) y `blob:` (vistas previas), marcos `blob:` para el PDF.
 */
export function politicaWeb(hashes: string[]): string {
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}
