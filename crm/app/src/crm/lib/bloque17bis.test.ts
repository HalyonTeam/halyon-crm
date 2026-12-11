// Bloque 17 bis · clases fijas y planes (CL1), tope y clase entera (AU-50),
// avisos y fidelización: las reglas de pantalla.
import { describe, expect, it } from 'vitest';
import type { Entrante } from '@/lib/crm-api';
import { claveHorario, linkEscribinos, precioDelPlan, sePuedeElegir, textoSinHorario, tocarHorario, vecesTexto, type Eleccion } from '@/lib/fijas';
import { nuevaOperacion, operaciones, textoCanje } from '@/lib/operacion';
import { monto } from '@/lib/formato';
import { linkDe, queEntro } from './entrantes-store';
import { textoDeLaCorreccion, textoDelSello } from '@/crm/pages/turnos/util';
import { planesParaGuardar } from '@/crm/pages/ajustes/turnos-planes';

const h = (dia: number, hora: string, clave = 'yoga'): Eleccion => ({ clave, dia, hora });

describe('CL1 · elegir los días del plan', () => {
  it('suma hasta las veces del plan; con el plan completo, el nuevo reemplaza al último', () => {
    let e: Eleccion[] = [];
    e = tocarHorario(e, h(1, '18:00'), 2);
    e = tocarHorario(e, h(3, '18:00'), 2);
    expect(e.map((x) => x.dia)).toEqual([1, 3]);
    e = tocarHorario(e, h(5, '18:00'), 2);
    expect(e.map((x) => x.dia)).toEqual([1, 5]);
    // Tocar uno elegido lo saca
    e = tocarHorario(e, h(1, '18:00'), 2);
    expect(e.map((x) => x.dia)).toEqual([5]);
    // Sin plan no hay tope
    let libre: Eleccion[] = [];
    for (const d of [1, 2, 3, 4]) libre = tocarHorario(libre, h(d, '09:00'), null);
    expect(libre).toHaveLength(4);
  });

  it('un horario sin lugar no se puede elegir (salvo que ya fuera suyo)', () => {
    expect(sePuedeElegir(0)).toBe(false);
    expect(sePuedeElegir(0, true)).toBe(true);
    expect(sePuedeElegir(2)).toBe(true);
    expect(claveHorario('yoga', 1, '18:00')).toBe('yoga|1|18:00');
  });

  it('"Escribinos" va al WhatsApp del negocio con el pedido; si no hay, teléfono o mail', () => {
    const plan = { id: 'p3', nombre: '3 veces por semana', veces: 3, precio: 40000 };
    const texto = textoSinHorario({ plan, franja: 'tarde' });
    expect(texto).toBe('Hola! Quiero 3 veces por semana a la tarde y no encuentro lugar. ¿Me ayudan?');
    const wa = linkEscribinos({ whatsapp: '5492494000888' }, texto);
    expect(wa?.por).toBe('whatsapp');
    expect(wa?.href).toBe(`https://wa.me/5492494000888?text=${encodeURIComponent(texto)}`);
    expect(linkEscribinos({ telefono: '249 400 1234' }, texto)).toEqual({ href: 'tel:2494001234', por: 'telefono' });
    expect(linkEscribinos({ mail: 'hola@yoga.test' }, texto)?.href).toMatch(/^mailto:hola@yoga\.test\?subject=/);
    expect(linkEscribinos({}, texto)).toBeNull();
    // Con un plan con nombre propio lo dice
    expect(textoSinHorario({ plan: { nombre: 'Plan libre', veces: 2, precio: null }, franja: 'manana', nombre: 'Flor' })).toBe('Hola! Soy Flor. Quiero el plan Plan libre (2 veces por semana) a la mañana y no encuentro lugar. ¿Me ayudan?');
  });

  it('el precio del plan es informativo y se muestra con su detalle', () => {
    expect(precioDelPlan({ precio: 32000, moneda: 'ARS', detalle: 'Por mes' }, monto)).toMatch(/32\.000 · Por mes$/);
    expect(precioDelPlan({ precio: null, detalle: null }, monto)).toBeNull();
    expect(vecesTexto(1)).toBe('1 vez por semana');
  });

  it('los planes se guardan prolijos (sin los que quedaron sin nombre)', () => {
    const r = planesParaGuardar([
      { id: 'a', nombre: ' 2 veces ', veces: 2, precio: '32.000', detalle: '', activo: true },
      { nombre: '', veces: 1, precio: '', detalle: '', activo: true },
    ]);
    expect(r).toEqual([{ id: 'a', nombre: '2 veces', veces: 2, precio: 32000, detalle: null, activo: true }]);
  });

  it('un pedido de clases fijas en lo que entra lleva a "Alumnos fijos"', () => {
    const x: Entrante = { id: 'f1', tipo: 'fija', nombre: 'Flor', telefono: null, contacto_id: null, inicio: null, que: '2 veces: Lun 18:00, Mié 18:00', estado: 'pendiente', origen: 'web', entro: '2026-09-30T10:00:00Z', whatsapp: false };
    expect(linkDe(x)).toBe('/crm/turnos?vista=fijos&fija=f1');
    expect(queEntro(x)).toBe('Pidió clases fijas por tu página');
  });
});

describe('AU-59 · número de operación', () => {
  it('es el mismo mientras no sale bien, y uno nuevo después', () => {
    const ops = operaciones();
    const a = ops.para('tarjeta-1');
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(ops.para('tarjeta-1')).toBe(a);
    expect(ops.para('tarjeta-2')).not.toBe(a);
    ops.listo('tarjeta-1');
    expect(ops.para('tarjeta-1')).not.toBe(a);
    expect(nuevaOperacion()).not.toBe(nuevaOperacion());
  });
});

describe('AU-62 · confirmaciones y correcciones de la tarjeta', () => {
  it('antes de canjear un premio se confirma con lo que se descuenta', () => {
    expect(textoCanje({ nombre: 'Florencia Pérez', premio: 'Un corte gratis', meta: 10, unidad: 'sellos' })).toBe('¿Le entregás "Un corte gratis" a Florencia? Se le descuentan 10 sellos de la tarjeta.');
  });

  it('al corregir un "vino" dice qué pasó con la tarjeta', () => {
    expect(textoDeLaCorreccion('Florencia Pérez', { descontado: 1, premio_usado: false, unidad: 'sello' })).toBe('Se le descontó 1 sello de la tarjeta a Florencia.');
    expect(textoDeLaCorreccion('Florencia', { descontado: 0, premio_usado: true, unidad: 'sello' })).toMatch(/no se tocó: ya había usado el premio/);
    expect(textoDeLaCorreccion('Florencia', { descontado: 0, premio_usado: false, unidad: 'sello' })).toBeNull();
  });

  it('AU-61: si el sello quedó para reintentar, se dice', () => {
    expect(textoDelSello('Flor', { pendiente: true, saldo: 0, sumo: 0, premio_listo: false })).toMatch(/se reintenta solo/);
  });
});
