// Bloque 15 · Turnos y Clases para lanzar: las reglas de pantalla.
import { describe, expect, it } from 'vitest';
import type { Entrante } from '@/lib/crm-api';
import { esActivo, navPara } from '@/crm/config/nav';
import { linkDe, nuevosDesde, queEntro } from './entrantes-store';
import { cierreDelDia, textoDelSello } from '@/crm/pages/turnos/util';
import { textoCierre } from '@/crm/pages/ajustes/turnos-cierres';
import { linkParaCambiarTipo } from '@/crm/pages/ajustes/turnos-tipo';
import { porDondeSale } from '@/crm/pages/turnos/avisar-cliente';
import { filtroTurnos } from '@/crm/pages/contacts/page';
import { columnasDeSellos } from '@/components/halyon/tarjeta-fidelidad';

const entrante = (id: string, entro: string, extra: Partial<Entrante> = {}): Entrante => ({
  id,
  tipo: 'turno',
  nombre: 'Sofía',
  telefono: null,
  contacto_id: null,
  inicio: '2026-10-15T13:00:00.000Z',
  que: 'Corte',
  estado: 'confirmed',
  origen: 'web',
  entro,
  whatsapp: false,
  ...extra,
});

describe('T11/T12 · lo que entra', () => {
  it('se anuncia solo lo que entró después de la última vez (nada en la primera carga; todo si antes no había nada)', () => {
    const items = [entrante('b', '2026-10-01T10:05:00Z'), entrante('a', '2026-10-01T10:00:00Z')];
    expect(nuevosDesde(null, items, true)).toEqual([]);
    expect(nuevosDesde(null, items).map((x) => x.id)).toEqual(['b', 'a']);
    expect(nuevosDesde('2026-10-01T10:00:00Z', items).map((x) => x.id)).toEqual(['b']);
    expect(nuevosDesde('2026-10-01T10:05:00Z', items)).toEqual([]);
  });

  it('cada cosa lleva a su día y se abre; se dice qué entró y por dónde', () => {
    const t = entrante('t1', 'x');
    expect(linkDe(t)).toMatch(/^\/crm\/turnos\?dia=\d{4}-\d{2}-\d{2}&turno=t1$/);
    expect(linkDe({ ...t, tipo: 'reserva' })).toMatch(/&reserva=t1$/);
    expect(queEntro(t)).toBe('Turno nuevo por tu página');
    expect(queEntro({ tipo: 'clase', origen: 'whatsapp' })).toBe('Se anotó a una clase por WhatsApp');
    expect(queEntro({ tipo: 'reserva', origen: 'manual' })).toBe('Reserva nueva');
  });
});

describe('T2 · Fidelización en el menú', () => {
  const turnos = { hasSales: false, hasAppointments: true };
  // CV-219 (12/10 noche): ya no depende de la tarjeta (ahí están también las gift cards y los cupones):
  // va si el plan la incluye y el dueño no la sacó del menú
  it('aparece debajo de Turnos si el plan la incluye (y se puede sacar del menú)', () => {
    const ids = (f: Parameters<typeof navPara>[0]) => navPara(f, 'owner').map((i) => i.id);
    const con = ids(turnos);
    expect(con.indexOf('fidelidad')).toBe(con.indexOf('turnos') + 1);
    expect(ids({ ...turnos, planIncluye: { fidelizacion: false } })).not.toContain('fidelidad');
    expect(ids({ ...turnos, ocultos: ['fidelidad'] })).not.toContain('fidelidad');
    expect(ids({ hasSales: true, hasAppointments: false, fidelidad: true })).not.toContain('fidelidad');
    expect(ids({ hasSales: true, hasAppointments: false, pedidos: true })).toContain('fidelidad');
  });

  it('respeta el acceso a la sección Turnos', () => {
    expect(navPara({ ...turnos, fidelidad: true }, 'vendedor', undefined, undefined, { turnos: 'no' }).map((i) => i.id)).not.toContain('fidelidad');
  });

  it('en Fidelización se marca solo Fidelización (no Turnos también)', () => {
    const items = [{ path: '/crm/turnos' }, { path: '/crm/turnos/fidelidad' }];
    expect(esActivo('/crm/turnos/fidelidad', items[0], items)).toBe(false);
    expect(esActivo('/crm/turnos/fidelidad', items[1], items)).toBe(true);
    expect(esActivo('/crm/turnos/configurar', items[0], items)).toBe(true);
    expect(esActivo('/crm/turnos', items[0], items)).toBe(true);
    expect(esActivo('/crm/turnosx', items[0], items)).toBe(false);
  });
});

describe('T10 · feriados y cierres en la pantalla', () => {
  const d = { config: { cierres: [{ desde: '2027-01-10', hasta: '2027-01-20', motivo: 'Vacaciones' }], feriados_abiertos: ['2026-12-08'] }, feriados: [{ fecha: '2026-10-12', nombre: 'Diversidad' }, { fecha: '2026-12-08', nombre: 'Inmaculada' }] };
  it('dice por qué está cerrado, y un feriado en que abre no cuenta', () => {
    expect(cierreDelDia(d, '2027-01-15')).toBe('Vacaciones');
    expect(cierreDelDia(d, '2026-10-12')).toBe('feriado');
    expect(cierreDelDia(d, '2026-12-08')).toBeNull();
    expect(cierreDelDia(d, '2026-10-13')).toBeNull();
    expect(cierreDelDia(null, '2026-10-12')).toBeNull();
  });
  it('el cierre se lee en simple', () => {
    expect(textoCierre({ desde: '2027-01-10', hasta: '2027-01-20' })).toBe('Del 10 ene al 20 ene');
    expect(textoCierre({ desde: '2026-10-12', hasta: '2026-10-12' })).toBe('El lunes 12 de octubre');
  });
});

// Bloque 17: el soporte es por mail ; el WhatsApp de Halyon no se ofrece más
describe('T1 · cambiar el tipo de negocio se pide por mail', () => {
  it('abre un mail al soporte con el pedido escrito', () => {
    const l = linkParaCambiarTipo('Estudio Sol', 'clases');
    expect(l.startsWith('mailto:soporte@example.com?')).toBe(true);
    expect(l).not.toContain('wa.me');
    expect(decodeURIComponent(l)).toContain('Estudio Sol');
    expect(decodeURIComponent(l)).toContain('Clases con cupo');
  });
});

describe('T5 y T15 · avisos al cliente', () => {
  it('al sumar el sello dice si se le avisó y, si no, por qué', () => {
    const base = { saldo: 4, sumo: 1, premio_listo: false };
    expect(textoDelSello('Sofía Pérez', { ...base, aviso: { enviado: 'texto' } })).toBe('Sumó en su tarjeta: ya tiene 4. Se lo avisamos por WhatsApp.');
    expect(textoDelSello('Sofía', { ...base, aviso: { enviado: false, motivo: 'fuera_24h' } })).toMatch(/No le avisamos: pasaron más de 24 h/);
    expect(textoDelSello('Sofía', { ...base, premio_listo: true, aviso: null })).toBe('¡Sofía llegó al premio! Canjealo desde su ficha.');
  });
  it('antes de mandar, dice por dónde va a salir', () => {
    expect(porDondeSale({ ventana_abierta: true, con_plantilla: true, telefono: '+54' })).toMatch(/mensaje común/);
    expect(porDondeSale({ ventana_abierta: false, con_plantilla: true, telefono: '+54' })).toMatch(/plantilla aprobada/);
    expect(porDondeSale({ ventana_abierta: false, con_plantilla: false, telefono: null })).toMatch(/No tiene teléfono/);
  });
});

describe('T3 · contactos de un negocio de turnos', () => {
  const ahora = new Date('2026-10-01T12:00:00Z').getTime();
  it('filtra por turno por venir y por los que hace rato que no vienen', () => {
    const conProximo = { turnos: { proximo: '2026-10-05T12:00:00Z', ultima_visita: null, visitas: 0 } };
    const dormido = { turnos: { proximo: null, ultima_visita: '2026-06-01T12:00:00Z', visitas: 3 } };
    const reciente = { turnos: { proximo: null, ultima_visita: '2026-09-20T12:00:00Z', visitas: 1 } };
    expect(filtroTurnos(conProximo, 'proximo', ahora)).toBe(true);
    expect(filtroTurnos(dormido, 'proximo', ahora)).toBe(false);
    expect(filtroTurnos(dormido, 'hace_rato', ahora)).toBe(true);
    expect(filtroTurnos(reciente, 'hace_rato', ahora)).toBe(false);
    expect(filtroTurnos({}, 'todos', ahora)).toBe(true);
  });
});

describe('T4 · la tarjeta como pase', () => {
  it('los sellos se acomodan parejos', () => {
    expect(columnasDeSellos(3)).toBe(3);
    expect(columnasDeSellos(8)).toBe(4);
    expect(columnasDeSellos(10)).toBe(5);
    expect(columnasDeSellos(12)).toBe(6);
    expect(columnasDeSellos(30)).toBe(10);
  });
});
