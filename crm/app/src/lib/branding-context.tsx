/**
 * Branding context — carga el branding del workspace (nombre, logo, color).
 * El color no pinta la app (D1): se usa en la página pública del negocio.
 * También expone refresh() para que el form de Settings pueda re-fetchear
 * después de guardar.
 */

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { brandingApi, type ApiBranding } from './crm-api';
import { useAuth } from './auth-context';

interface BrandingContextValue {
  branding: ApiBranding | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

const BrandingContext = createContext<BrandingContextValue | null>(null);

// D1 (03/10): el color de marca de cada empresa va solo en su página pública
// (booking, mesa y fijo lo ponen ellas mismas). La app queda en tinta para
// todos, así el violeta de Pipo y los colores de estado no chocan con el del
// cliente. Por si quedó de una versión anterior, se limpia lo que pintaba.
function applyBranding(_branding: ApiBranding | null) {
  const root = document.documentElement;
  root.style.removeProperty('--marca');
  root.style.removeProperty('--primary');
  root.style.removeProperty('--primary-foreground');
}

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [branding, setBranding] = useState<ApiBranding | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) {
      setBranding(null);
      applyBranding(null);
      setLoading(false);
      return;
    }
    try {
      const b = await brandingApi.get();
      setBranding(b);
      applyBranding(b);
    } catch {
      // sin branding, queda el default. No es crítico.
      setBranding(null);
      applyBranding(null);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <BrandingContext.Provider value={{ branding, loading, refresh }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding(): BrandingContextValue {
  const ctx = useContext(BrandingContext);
  if (!ctx) {
    // Fallback no-op para componentes que se rendericen fuera del provider (ej: login).
    return {
      branding: null,
      loading: false,
      refresh: async () => {},
    };
  }
  return ctx;
}
