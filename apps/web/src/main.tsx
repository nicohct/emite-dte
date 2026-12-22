import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { Avisos } from './ui/avisos';
import { ProveedorConfirmacion } from './ui/confirmacion';
import './estilos/tema.css';
import './estilos.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('No existe el elemento #root');
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <ProveedorConfirmacion>
        <App />
        <Avisos />
      </ProveedorConfirmacion>
    </BrowserRouter>
  </StrictMode>,
);
