import { Toaster, toast } from 'sonner';
import { leerTema } from '../tema';

/**
 * Avisos breves que se apilan en una esquina y se van solos («Guardado», «Enviado al SII»). Para
 * un error que hay que leer, mejor `Aviso` en la pantalla.
 */
export const avisar = toast;

export function Avisos() {
  const tema = leerTema();
  return (
    <Toaster
      position="bottom-right"
      richColors
      closeButton
      theme={tema === 'oscuro' ? 'dark' : tema === 'claro' ? 'light' : 'system'}
      toastOptions={{ className: 'font-sans' }}
    />
  );
}
