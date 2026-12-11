import { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { Preguntador } from '@/components/halyon/preguntador';
import { AuthProvider } from '@/lib/auth-context';
import { BrandingProvider } from '@/lib/branding-context';
import { vigilarTrabas } from '@/lib/destrabar';
import { ModulesProvider } from './providers/modules-provider';

// AU-10: por su nombre (import.meta.env entero mete todas las variables en el código público)
const BASE_URL = import.meta.env.BASE_URL;

export function App() {
  // Si un menú o diálogo deja la página bloqueada al cerrarse, se destraba sola (P31)
  useEffect(() => vigilarTrabas(), []);
  return (
    <BrowserRouter basename={BASE_URL}>
      <AuthProvider>
        <BrandingProvider>
          <Toaster />
          <Preguntador />
          <ModulesProvider />
        </BrandingProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
