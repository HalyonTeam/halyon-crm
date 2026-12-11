import { describe, expect, it } from 'vitest';
import { gruposDelMenu, navCelular, navPara } from './nav';

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
const ventas = { hasSales: true, hasAppointments: false };

describe('menú según el rol y los permisos (P49)', () => {
  it('ventas no ve Reportes si el dueño no se lo habilitó', () => {
    expect(ids(navPara(ventas, 'vendedor'))).not.toContain('reportes');
    expect(ids(navPara(ventas, 'vendedor', undefined, { reportes: false }))).not.toContain('reportes');
  });

  it('con el permiso, ventas ve Reportes (pero no Proyectos, que sigue siendo de gestión)', () => {
    const menu = ids(navPara(ventas, 'vendedor', undefined, { reportes: true }));
    expect(menu).toContain('reportes');
    expect(menu).not.toContain('proyectos');
  });

  it('10/10: en la inmobiliaria, el asesor comercial ve Propiedades (y no sale del menú simple)', () => {
    const inmo = { hasSales: true, hasAppointments: false, propiedades: true };
    expect(ids(navPara(inmo, 'vendedor'))).toContain('proyectos');
    const lleno = { hasSales: true, hasAppointments: true, propiedades: true, fidelidad: true, hasProducts: true };
    expect(ids(navPara(lleno, 'vendedor'))).toContain('proyectos');
  });

  it('A17: quien no es dueño ve como mucho 7 (si vende y da turnos, sale primero Fidelización)', () => {
    const mixto = { hasSales: true, hasAppointments: true, fidelidad: true, hasProducts: true };
    const vendedor = ids(navPara(mixto, 'vendedor'));
    expect(vendedor.length).toBeLessThanOrEqual(7);
    expect(vendedor).not.toContain('fidelidad');
    expect(vendedor).toEqual(expect.arrayContaining(['hoy', 'conversaciones', 'embudo', 'turnos', 'contactos', 'tareas']));
    // Lo habilitado a propósito no cuenta
    expect(ids(navPara(mixto, 'vendedor', undefined, { reportes: true }))).toContain('reportes');
    // El dueño ve todo
    expect(ids(navPara(mixto, 'owner')).length).toBeGreaterThan(7);
  });

  it('dueños y administradores ven todo, sin mirar los permisos', () => {
    expect(ids(navPara(ventas, 'owner', undefined, { reportes: false }))).toEqual(expect.arrayContaining(['reportes', 'proyectos']));
    expect(ids(navPara(ventas, 'admin'))).toEqual(expect.arrayContaining(['reportes', 'proyectos']));
  });
});

describe('roles por sección en el menú (FB-G4)', () => {
  const f = { hasSales: true, hasAppointments: true };
  it('Productos (V1) aparece para quien vende y es de gestión; una empresa solo de turnos no lo ve', () => {
    expect(ids(navPara({ ...ventas, hasProducts: true }, 'owner'))).toContain('productos');
    expect(ids(navPara({ ...ventas, hasProducts: true }, 'vendedor'))).not.toContain('productos');
    expect(ids(navPara({ hasSales: false, hasAppointments: true, hasProducts: false }, 'owner'))).not.toContain('productos');
  });

  it('una sección en "no" no aparece para ese rol', () => {
    const ids = navPara(f, 'vendedor', undefined, undefined, { embudo: 'no', charlas: 'ver' }).map((i) => i.id);
    expect(ids).not.toContain('embudo');
    expect(ids).toContain('conversaciones');
  });
  it('dueños y administradores ven todo igual', () => {
    const ids = navPara(f, 'owner', undefined, undefined, { embudo: 'no' }).map((i) => i.id);
    expect(ids).toContain('embudo');
  });
});

describe('menú por secciones y barra del celular (04/10)', () => {
  const ventasF = { hasSales: true, hasAppointments: false, hasProducts: true };
  const turnosF = { hasSales: false, hasAppointments: true, fidelidad: true };

  it('ventas: Tu día, Seguimiento y Tu negocio, como en la maqueta', () => {
    const g = gruposDelMenu(navPara(ventasF, 'owner'), ventasF);
    expect(g.map((x) => x.titulo)).toEqual(['Tu día', 'Seguimiento', 'Tu negocio']);
    expect(ids(g[0]!.items)).toEqual(['hoy', 'conversaciones', 'correo']);
    expect(ids(g[1]!.items)).toEqual(['embudo', 'contactos', 'agenda', 'tareas']);
    expect(ids(g[2]!.items)).toEqual(['proyectos', 'productos', 'reportes']);
  });

  it('turnos: el grupo se llama según el rubro y las tareas van en Tu día', () => {
    const g = gruposDelMenu(navPara(turnosF, 'owner'), turnosF, { seccionTurnos: 'Clases', contactos: 'Alumnos' });
    expect(g.map((x) => x.titulo)).toEqual(['Tu día', 'Clases y alumnos', 'Tu negocio']);
    expect(ids(g[0]!.items)).toContain('tareas');
    expect(ids(g[1]!.items)).toEqual(['turnos', 'contactos', 'fidelidad']);
  });

  it('12/10: la barra de abajo es Hoy, Chats y el centro del rubro (después va Pipo y "Más", con Contactos)', () => {
    expect(ids(navCelular(navPara(ventasF, 'owner')).principales)).toEqual(['hoy', 'conversaciones', 'embudo']);
    const turnos = navCelular(navPara(turnosF, 'owner'));
    expect(ids(turnos.principales)).toEqual(['hoy', 'conversaciones', 'turnos']);
    expect(ids(turnos.resto)).toContain('contactos');
    // Sin Chats (plan Gratis): Clientes en su lugar
    expect(ids(navCelular(navPara({ ...ventasF, chats: false }, 'owner')).principales)).toEqual(['hoy', 'contactos', 'embudo']);
  });

  it('CV-153: sin Pipo, Chats vuelve a la barra', () => {
    expect(ids(navCelular(navPara(ventasF, 'owner'), false).principales)).toEqual(['hoy', 'conversaciones', 'embudo', 'contactos']);
  });

  it('A10: sin casilla de correo, Correo no va en el menú', () => {
    expect(ids(navPara({ ...turnosF, correo: false }, 'owner'))).not.toContain('correo');
    expect(ids(navPara({ ...turnosF, correo: true }, 'owner'))).toContain('correo');
    expect(ids(navPara(turnosF, 'owner'))).toContain('correo');
  });
});

describe('Chats según el plan (05/10)', () => {
  it('en Gratis (sin chats ni charlas de antes) no va en el menú; con el dato vacío o con chats, sí', () => {
    expect(ids(navPara({ ...ventas, chats: false }, 'owner'))).not.toContain('conversaciones');
    expect(ids(navPara({ ...ventas, chats: true }, 'owner'))).toContain('conversaciones');
    expect(ids(navPara(ventas, 'owner'))).toContain('conversaciones');
  });
});

describe('CV-170 · Pedidos en el menú', () => {
  const comercio = { hasSales: true, hasAppointments: false, hasProducts: true, pedidos: true };

  it('aparece solo con Pedidos prendido, y lo ve también quien vende', () => {
    expect(ids(navPara(ventas, 'owner'))).not.toContain('pedidos');
    expect(ids(navPara(comercio, 'owner'))).toContain('pedidos');
    expect(ids(navPara(comercio, 'vendedor'))).toContain('pedidos');
  });

  it('sin acceso a Proyectos, no aparece', () => {
    expect(ids(navPara(comercio, 'vendedor', undefined, {}, { proyectos: 'no' }))).not.toContain('pedidos');
  });

  it('va primero en Seguimiento y en el centro de la barra del celular', () => {
    const g = gruposDelMenu(navPara(comercio, 'owner'), comercio);
    expect(ids(g[1]!.items)[0]).toBe('pedidos');
    expect(ids(navCelular(navPara(comercio, 'owner')).principales)).toEqual(['hoy', 'conversaciones', 'pedidos']);
  });
});

describe('CV-191: el Embudo se puede apagar', () => {
  it('con el Embudo apagado (con Pedidos viene así) no está en el menú; sin el dato, sí', () => {
    expect(ids(navPara({ ...ventas, pedidos: true, embudo: false }, 'owner'))).not.toContain('embudo');
    expect(ids(navPara({ ...ventas, pedidos: true, embudo: false }, 'owner'))).toContain('pedidos');
    expect(ids(navPara(ventas, 'owner'))).toContain('embudo');
  });
});

describe('CV-219 · el menú que elige el dueño', () => {
  const comercio = { hasSales: true, hasAppointments: false, pedidos: true, pos: true, cocina: true };
  it('lo oculto no va (tampoco para el equipo) y sin tope automático si ya lo eligió', () => {
    expect(navPara({ ...comercio, ocultos: ['contactos', 'tareas'] }, 'owner').map((i) => i.id)).not.toContain('contactos');
    expect(navPara({ ...comercio, ocultos: ['contactos'] }, 'vendedor').map((i) => i.id)).not.toContain('contactos');
  });
  it('la barra del celular: Hoy y las dos elegidas', () => {
    const items = navPara(comercio, 'owner');
    expect(navCelular(items, true, ['pos', 'cocina']).principales.map((i) => i.id)).toEqual(['hoy', 'pos', 'cocina']);
    expect(navCelular(items, true, null).principales.map((i) => i.id)).toEqual(['hoy', 'conversaciones', 'pedidos']);
  });
});
