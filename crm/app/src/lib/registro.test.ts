// Registro propio (Bloque 8): qué tiene que estar completo antes de mandar.
import { describe, expect, it } from 'vitest';
import { armadoDe, BORRADOR_VACIO, delSitio, faltantes, mailValido, pedidosDelAlta, RUBROS, telefonoValido } from './registro';

const completo = { ...BORRADOR_VACIO, nombre: 'Lucía', email: 'lucia@negocio.com', telefono: '+54 9 249 400-0456', negocio: 'Estudio Sol', plantilla: 'turnos' as const, acepta: true };

describe('registro propio', () => {
  it('con todo cargado no falta nada', () => {
    expect(faltantes(completo)).toEqual([]);
  });

  it('avisa qué falta, en orden y en simple', () => {
    expect(faltantes(BORRADOR_VACIO)).toEqual(['tu nombre', 'un mail válido', 'el nombre de tu negocio', 'el rubro', 'aceptar los términos']);
  });

  it('con Google el mail ya viene: no se pide', () => {
    expect(faltantes({ ...completo, email: '' }, { conMail: false })).toEqual([]);
    expect(faltantes({ ...completo, email: '' })).toEqual(['un mail válido']);
  });

  it('el teléfono es opcional, pero si se escribe tiene que ser uno', () => {
    expect(telefonoValido('')).toBe(true);
    expect(telefonoValido('249 400 0456')).toBe(true);
    expect(telefonoValido('12')).toBe(false);
    expect(faltantes({ ...completo, telefono: 'abc' })).toEqual(['un teléfono válido']);
  });

  it('sin aceptar los términos no se puede registrar', () => {
    expect(faltantes({ ...completo, acepta: false })).toEqual(['aceptar los términos']);
  });

  it('valida el mail y ofrece los tres rubros sin nombrar al proveedor', () => {
    expect(mailValido('nadie@')).toBe(false);
    expect(mailValido('a@b.co')).toBe(true);
    expect(RUBROS.map((r) => r.id)).toEqual(['ventas', 'turnos', 'inmobiliaria']);
    expect(JSON.stringify(RUBROS)).not.toMatch(/kapso|zernio/i);
  });
});

describe('código de 6 números (ON2, Bloque 18 A)', () => {
  it('se queda con los números, a lo sumo 6 (pegado con espacios o guiones también sirve)', async () => {
    const { limpiarCodigo } = await import('./registro');
    expect(limpiarCodigo('482 913')).toBe('482913');
    expect(limpiarCodigo('48-29-13')).toBe('482913');
    expect(limpiarCodigo('4829131234')).toBe('482913');
    expect(limpiarCodigo('abc')).toBe('');
    expect(limpiarCodigo('004213')).toBe('004213');
  });

  it('la espera para pedir otro código se lee en minutos y segundos', async () => {
    const { textoEspera } = await import('./registro');
    expect(textoEspera(60)).toBe('1:00');
    expect(textoEspera(45)).toBe('0:45');
    expect(textoEspera(5)).toBe('0:05');
    expect(textoEspera(-3)).toBe('0:00');
  });
});

describe('CV-49 · lo que trae el link del sitio', () => {
  it('preelige el rubro (con el tipo de negocio) y guarda el plan y de dónde vino', () => {
    expect(delSitio('?rubro=clases&plan=negocio&utm_source=instagram&utm_campaign=lanzamiento')).toEqual({
      plantilla: 'turnos',
      tipo_negocio: 'clases',
      plan: 'negocio',
      utm: { utm_source: 'instagram', utm_campaign: 'lanzamiento' },
    });
    expect(delSitio('?rubro=inmobiliarias')).toEqual({ plantilla: 'inmobiliaria', tipo_negocio: null });
  });
  it('lo que no se entiende se ignora', () => {
    expect(delSitio('?rubro=astronautas&plan=oro')).toEqual({});
    expect(delSitio('')).toEqual({});
  });
});

describe('CV-170 · Restauración y comida en el alta', () => {
  it('vende productos (arranca con Pedidos)', () => {
    expect(armadoDe('no', ['Restauración y comida'])?.vende).toBe('productos');
  });
  it('con salón: mesas y caja; con delivery: envíos; sin elegir: las dos', () => {
    expect(pedidosDelAlta(['Restauración y comida'], ['Restaurante o bar'])).toEqual({ mesas: true, envio: false });
    expect(pedidosDelAlta(['Restauración y comida'], ['Rotisería o viandas'])).toEqual({ mesas: false, envio: true });
    expect(pedidosDelAlta(['Restauración y comida'], [])).toEqual({ mesas: true, envio: true });
    expect(pedidosDelAlta(['Comercio'], ['Comida y bebidas'])).toBeNull();
  });
});
