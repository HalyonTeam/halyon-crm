import { describe, expect, it } from 'vitest';
import { queHizoSoporte } from './comun';

describe('CV-147 · el historial de soporte en castellano', () => {
  it('las charlas, con su frase', () => {
    expect(queHizoSoporte('POST', '/api/conversaciones/7af13be9-bab1/archivo')).toBe('Mandó un archivo en una charla');
    expect(queHizoSoporte('PATCH', '/api/conversaciones/7af13be9')).toBe('Cambió una charla (asignar, archivar o pausar el agente)');
  });
  it('lo demás, por la sección', () => {
    expect(queHizoSoporte('DELETE', '/api/contacts/123')).toBe('Borró un contacto');
    expect(queHizoSoporte('PATCH', '/api/ajustes/bot')).toBe('Cambió la configuración');
  });
  it('nunca muestra la dirección técnica', () => {
    expect(queHizoSoporte('POST', '/api/algo-nuevo/1')).toBe('Hizo un cambio en la empresa');
  });
});
