import './styles/globals.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { config as zodConfig } from 'zod';
import { App } from './App';
import { registrarServiceWorker } from './lib/web-app';

// Fix CSP: Zod v4 hace una "probe" con new Function() para detectar JIT.
// En browsers con CSP estricta genera securitypolicyviolation aunque sea
// inocuo. Forzamos jitless mode para evitar el ruido.
// Ref: zod v4 — src/v4/core/util.ts línea 145
zodConfig({ jitless: true });

// Web app (A5.1): abre rápido, anda sin internet y recibe avisos
registrarServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
