import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Modo demonstração (arquivo único): prepara o banco embutido no navegador.
// Em produção este trecho é removido na compilação.
if (import.meta.env.MODE === 'demo') {
  import('./demo/DemoBoot').then(({ mountDemoBoot }) => mountDemoBoot());
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
