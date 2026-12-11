// CV-108 · El alta adentro del CRM: qué se puede saltear, qué no, y que cada
// pieza esté donde Maxi la pidió.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { armadoDe, BORRADOR_VACIO, delRubroInicio, ELEGIBLES, faltaEnPaso, PASOS_ALTA, PASOS_OBLIGATORIOS, queHaceDelAlta, rubroInicioDelBorrador, RUBROS_INICIO, tocadosDe } from '@/lib/registro';
import { TEXTO_BIENVENIDA_BETA } from '@/crm/components/bienvenida-beta';

const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
const vacio = { ...BORRADOR_VACIO, acepta: true };

describe('CV-194 · el alta en una sola pantalla (13/10)', () => {
  it('una sola pantalla: ya no arranca con "¿trabajás con turnos?"', () => {
    expect(PASOS_ALTA).toEqual(['negocio']);
    expect(PASOS_OBLIGATORIOS).toEqual(['negocio']);
    expect(RUBROS_INICIO.map((r) => r.id)).toEqual(['comercio', 'comida', 'turnos', 'clases', 'inmobiliaria', 'servicios', 'agencia', 'oficios', 'otro']);
  });

  it('sin rubro o sin cuántos atienden no se sigue; el nombre del negocio puede esperar', () => {
    expect(faltaEnPaso('negocio', vacio)).toEqual(['a qué te dedicás', 'cuántos atienden']);
    const conRubro = { ...vacio, ...delRubroInicio('turnos', []), equipo: 'solo' as const };
    expect(faltaEnPaso('negocio', conRubro)).toEqual([]);
    expect(faltaEnPaso('negocio', { ...conRubro, negocio: 'E' })).toEqual(['el nombre completo de tu negocio']);
  });

  it('quien entró con Google desde la pantalla de entrar acepta los términos ahí mismo', () => {
    expect(faltaEnPaso('negocio', { ...BORRADOR_VACIO, ...delRubroInicio('comercio', []), equipo: 'chico' })).toEqual(['aceptar los términos']);
  });

  it('el rubro arma lo de siempre: turnos y clases con lo que toca (o el de siempre), el resto con sus subrubros', () => {
    expect(armadoDe(delRubroInicio('turnos', []).modo, delRubroInicio('turnos', []).elegidos)).toEqual({ rubro: 'estetica', plantilla: 'turnos', tipo_negocio: 'servicios' });
    const salud = delRubroInicio('turnos', ['Consultorio', 'Nutrición']);
    expect(armadoDe(salud.modo, salud.elegidos)?.rubro).toBe('salud');
    const yoga = delRubroInicio('clases', ['Yoga']);
    expect(armadoDe(yoga.modo, yoga.elegidos)).toEqual({ rubro: 'gimnasio', plantilla: 'turnos', tipo_negocio: 'clases' });
    const casa = delRubroInicio('inmobiliaria', ['Alquiler', 'Tasaciones']);
    expect(armadoDe(casa.modo, casa.elegidos)?.plantilla).toBe('inmobiliaria');
    expect(casa.subrubros).toEqual(['Alquiler', 'Tasaciones']);
    const comida = delRubroInicio('comida', ['Delivery y para llevar']);
    expect(armadoDe(comida.modo, comida.elegidos)?.vende).toBe('productos');
    expect(armadoDe(delRubroInicio('agencia', []).modo, delRubroInicio('agencia', []).elegidos)?.vende).toBe('servicios');
    // Lo que no es del rubro no se cuela
    expect(delRubroInicio('comercio', ['Yoga']).subrubros).toEqual([]);
  });

  it('"a qué se dedica": lo que escribe gana; si no, lo que tocó', () => {
    const b = { ...vacio, ...delRubroInicio('turnos', ['Peluquería', 'Uñas']) };
    expect(queHaceDelAlta(b)).toBe('Peluquería, uñas');
    expect(queHaceDelAlta({ ...b, descripcion: 'Peluquería unisex en el centro' })).toBe('Peluquería unisex en el centro');
    expect(queHaceDelAlta({ ...vacio, ...delRubroInicio('inmobiliaria', ['Venta', 'Alquiler']) })).toBe('Inmobiliaria: venta y alquiler');
    expect(tocadosDe({ ...vacio, ...delRubroInicio('clases', []) })).toEqual([]);
  });

  it('un borrador viejo o el rubro del sitio caen en el rubro que corresponde', () => {
    expect(rubroInicioDelBorrador({ ...vacio, plantilla: 'turnos', tipo_negocio: 'clases' })).toBe('clases');
    expect(rubroInicioDelBorrador({ ...vacio, plantilla: 'inmobiliaria' })).toBe('inmobiliaria');
    expect(rubroInicioDelBorrador({ ...vacio, modo: 'no', elegidos: ['Oficios'] })).toBe('oficios');
    expect(rubroInicioDelBorrador(vacio)).toBeNull();
  });

  it('si toca varias cosas, gana el rubro que más se repite; la plantilla sale de cómo trabaja', () => {
    expect(armadoDe('turnos', ['Peluquería', 'Uñas', 'Consultorio'])).toEqual({ rubro: 'estetica', plantilla: 'turnos', tipo_negocio: 'servicios' });
    expect(armadoDe('turnos', ['Consultorio', 'Uñas'])).toEqual({ rubro: 'salud', plantilla: 'turnos', tipo_negocio: 'servicios' });
    expect(armadoDe('clases', ['Yoga', 'Otra cosa'])).toEqual({ rubro: 'gimnasio', plantilla: 'turnos', tipo_negocio: 'clases' });
    expect(armadoDe('no', ['Inmobiliaria'])).toEqual({ rubro: 'inmobiliaria', plantilla: 'inmobiliaria', tipo_negocio: null });
    expect(armadoDe('no', ['Comercio', 'Oficios'])?.plantilla).toBe('ventas');
    // Maxi (11/10): un comercio vende productos (arranca con "Pedidos"); una agencia, servicios
    expect(armadoDe('no', ['Comercio'])?.vende).toBe('productos');
    expect(armadoDe('no', ['Agencia o estudio'])?.vende).toBe('servicios');
    expect(armadoDe('turnos', [])).toBeNull();
  });

  it('sin restaurante por ahora (Maxi, 09/10)', () => {
    const todos = Object.values(ELEGIBLES).flat();
    expect(todos.some((e) => e.rubro === 'restaurante')).toBe(false);
  });

  it('la ventana: ancha, con lo que se arma a la derecha y sobre el CRM de fondo', () => {
    const src = leer('./alta-pasos.tsx');
    expect(src).toContain('lateral={<VistaDelAltaArmada armado={armado} lateral />}');
    expect(src).not.toContain('MODOS_ALTA');
    expect(src).toContain('<FondoCrm />');
    expect(leer('../components/halyon/ventana-onboarding.tsx')).toContain('aria-modal="true"');
    // El OK de Pipo, al final
    expect(leer('../crm/components/primer-ingreso.tsx')).toContain('gesto="da-el-ok"');
  });
});

describe('el registro: solo la cuenta', () => {
  it('con Google, o con mail, contraseña y los términos; sin el paso del código', () => {
    const src = leer('./registro-page.tsx');
    expect(src).toContain('signInWithGoogle');
    expect(src).toContain('contrasena: clave');
    expect(src).toContain('entrarConContrasena(email, clave)');
    expect(src).toContain('data-acepta');
    // 10/10 (Maxi): la contraseña, en un paso aparte
    expect(src).toContain("setEtapa('clave')");
    expect(src).not.toMatch(/Revisá tu mail/);
  });
});

describe('el mail se confirma adentro', () => {
  it('el cartel del CRM y el paso de WhatsApp del primer ingreso piden el código', () => {
    expect(leer('../crm/layout/components/app-shell.tsx')).toContain('workspace?.mail_sin_confirmar');
    expect(leer('../crm/components/primer-ingreso.tsx')).toContain('data-whatsapp-confirmar-mail');
    const form = leer('../components/halyon/confirmar-mail.tsx');
    expect(form).toContain('registroApi.verificar');
    expect(form).toContain('getIdToken(true)');
  });
});

describe('bienvenida a la beta', () => {
  it('cálida, en vos, sin prometer fechas, precios ni el beneficio (no está decidido)', () => {
    const todo = [TEXTO_BIENVENIDA_BETA.titulo, ...TEXTO_BIENVENIDA_BETA.parrafos, TEXTO_BIENVENIDA_BETA.ayuda].join(' ');
    expect(todo).toMatch(/beta/);
    expect(todo).toMatch(/gratis/);
    expect(todo).toMatch(/Feedback/);
    expect(todo).toMatch(/soporte@example\.com/);
    expect(todo).toMatch(/puede haber cosas que cambien/);
    expect(todo).not.toMatch(/\$|US\$|USD|para siempre|beneficio|canal extra|hasta el \d|días de prueba/i);
    expect(todo).not.toMatch(/\btú\b|\btienes\b|\bpuedes\b/);
  });

  it('sale una sola vez: al cerrarla se marca vista en la API', () => {
    expect(leer('../crm/components/bienvenida-beta.tsx')).toContain('bienvenidaBetaApi.vista()');
    expect(leer('../crm/layout/components/app-shell.tsx')).toMatch(/workspace\?\.bienvenida_beta && role === 'owner' && !enSoporte/);
  });
});
