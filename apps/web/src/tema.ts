/** Tema de la interfaz: claro, oscuro o el del sistema (por omisión). Se recuerda en el navegador. */
export type Tema = 'sistema' | 'claro' | 'oscuro';

export const CLAVE_TEMA = 'emite.tema';

export function leerTema(): Tema {
  try {
    const guardado = localStorage.getItem(CLAVE_TEMA);
    return guardado === 'claro' || guardado === 'oscuro' ? guardado : 'sistema';
  } catch {
    return 'sistema';
  }
}

/** Pone la clase `dark` o `light` en <html> (sin clase manda el sistema; ver estilos/tema.css). */
export function aplicarTema(tema: Tema, raiz: HTMLElement = document.documentElement): void {
  raiz.classList.toggle('dark', tema === 'oscuro');
  raiz.classList.toggle('light', tema === 'claro');
}

export function guardarTema(tema: Tema): void {
  try {
    if (tema === 'sistema') localStorage.removeItem(CLAVE_TEMA);
    else localStorage.setItem(CLAVE_TEMA, tema);
  } catch {
    // Sin almacenamiento (ventana privada): el tema dura lo que dure la página.
  }
  aplicarTema(tema);
}
