// Días para reuniones (05/10, pedido de Maxi): la empresa puede elegir que el
// agente ofrezca reuniones solo en días sueltos que habilita (config.reuniones:
// { modo: 'dias', dias: [{ fecha: 'AAAA-MM-DD', desde: 'HH:MM', hasta: 'HH:MM' }] }).
// Sin días habilitados, el agente no ofrece horarios: avisa que le escriben.
// Es lo que vale por defecto: una empresa que no eligió nada no ofrece horarios.
import { diaLocal, instanteLocal, sumarDias } from '../lib/hora.js';
import { z } from '../lib/validar.js';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DURACION_MIN = 30;

export const esquemaDias = z.object({
  modo: z.enum(['atencion', 'dias']),
  dias: z
    .array(
      z
        .object({
          fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          desde: z.string().regex(HORA),
          hasta: z.string().regex(HORA),
        })
        .refine((d) => d.desde < d.hasta, { message: 'La hora de inicio tiene que ser antes que la de fin' }),
    )
    .max(120)
    .default([]),
});

const minutos = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** El día de hoy en la zona de la empresa (AAAA-MM-DD). */
export const hoyAR = (ahora = new Date()) => diaLocal(ahora);

/** La config de reuniones de una empresa, con los días pasados afuera y ordenados. */
export function configReuniones(config, ahora = new Date()) {
  const r = config?.reuniones ?? {};
  const hoy = hoyAR(ahora);
  const dias = (Array.isArray(r.dias) ? r.dias : [])
    .filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) && HORA.test(d.desde) && HORA.test(d.hasta) && d.desde < d.hasta && d.fecha >= hoy)
    .sort((a, b) => (a.fecha + a.desde).localeCompare(b.fecha + b.desde));
  // Sin elegir nada, no se ofrecen horarios hasta marcar días (05/10, Maxi): el horario de atención solo si se eligió
  return { modo: r.modo === 'atencion' ? 'atencion' : 'dias', dias };
}

/** Inicios posibles (cada 30 minutos) dentro de los días habilitados, como fechas UTC. */
export function iniciosEnDias(dias) {
  const inicios = [];
  for (const d of dias) {
    for (let m = minutos(d.desde); m + DURACION_MIN <= minutos(d.hasta); m += DURACION_MIN) {
      inicios.push(instanteLocal(d.fecha, m));
    }
  }
  return inicios;
}

/** Hasta qué momento hay que mirar lo ocupado (el último día habilitado, con tope de 60 días). */
export function hastaDeLosDias(dias, desde = new Date()) {
  const tope = desde.getTime() + 60 * 86_400_000;
  const ultimo = dias.length ? instanteLocal(sumarDias(dias[dias.length - 1].fecha, 1), 0).getTime() - 1000 : desde.getTime();
  return new Date(Math.min(tope, Math.max(ultimo, desde.getTime())));
}
