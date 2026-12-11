import { afterEach, describe, expect, it, vi } from 'vitest';

/** Carga el módulo de nuevo con las variables de esta prueba (se leen al importarlo). */
async function cargar(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import('./pagina-propia');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('dirección propia de un negocio con subdominio (P32)', () => {
  const conSubdominio = { VITE_DOMINIO_PAGINAS: 'tudominio.com', VITE_APP_URL: 'https://app.tudominio.com' };

  it('reconoce el negocio y no los subdominios reservados', async () => {
    const { negocioDelDominio } = await cargar(conSubdominio);
    expect(negocioDelDominio('estetica.tudominio.com')).toBe('estetica');
    expect(negocioDelDominio('app.tudominio.com')).toBeNull();
    expect(negocioDelDominio('prueba.tudominio.com')).toBeNull();
    expect(negocioDelDominio('api-prueba.tudominio.com')).toBeNull();
  });

  it('quien entra a /login o /crm en el subdominio va al CRM', async () => {
    const { aDondeVaEnElSubdominio } = await cargar(conSubdominio);
    expect(aDondeVaEnElSubdominio('/login')).toBe('https://app.tudominio.com/login');
    expect(aDondeVaEnElSubdominio('/entrar')).toBe('https://app.tudominio.com/login');
    expect(aDondeVaEnElSubdominio('/crm/hoy')).toBe('https://app.tudominio.com/crm/hoy');
    expect(aDondeVaEnElSubdominio('/corte-y-brushing')).toBeNull();
    expect(aDondeVaEnElSubdominio('/')).toBeNull();
  });

  it('muestra la dirección como subdominio', async () => {
    const { direccionVisible, direccionPropia } = await cargar(conSubdominio);
    expect(direccionVisible('rosas')).toBe('rosas.tudominio.com');
    expect(direccionPropia('rosas')).toBe('https://rosas.tudominio.com');
  });

  it('CV-68 · lleva de la vieja a la nueva, en el subdominio o en /reservar', async () => {
    const { urlConDireccionNueva } = await cargar(conSubdominio);
    expect(urlConDireccionNueva('rosas', 'lasrosas', { hostname: 'rosas.tudominio.com', pathname: '/corte', search: '?x=1' })).toBe('https://lasrosas.tudominio.com/corte?x=1');
    expect(urlConDireccionNueva('rosas', 'lasrosas', { hostname: 'app.tudominio.com', pathname: '/reservar/rosas/corte', search: '' })).toBe('/reservar/lasrosas/corte');
  });
});

describe('instalación propia sin subdominios (lo que viene por defecto)', () => {
  const sinSubdominio = { VITE_DOMINIO_PAGINAS: '', VITE_APP_URL: 'https://crm.minegocio.com' };

  it('la página vive en /reservar/ de la app y no se confunde con un subdominio', async () => {
    const m = await cargar(sinSubdominio);
    expect(m.PAGINAS_CON_SUBDOMINIO).toBe(false);
    expect(m.DOMINIO_PAGINAS).toBe('crm.minegocio.com');
    expect(m.direccionVisible('rosas')).toBe('crm.minegocio.com/reservar/rosas');
    expect(m.direccionPropia('rosas')).toBe('https://crm.minegocio.com/reservar/rosas');
    expect(m.negocioDelDominio('rosas.crm.minegocio.com')).toBeNull();
  });

  it('nunca cae en el dominio de Halyon', async () => {
    const m = await cargar(sinSubdominio);
    expect(`${m.DOMINIO_PAGINAS} ${m.direccionVisible('x')}`).not.toMatch(/halyon/);
  });
});
