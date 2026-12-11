// CV-18: promos y descuentos por servicio. Se guardan en la configuración de
// turnos (workspaces.config.turnos.promos = { [servicioId]: promo }), así no
// hace falta tocar la tabla de servicios.
//
// Una promo: { tipo: 'precio' | 'porcentaje', valor, desde?, hasta?, dias?, etiqueta? }
//  - precio: el precio con descuento; porcentaje: cuánto se descuenta (1 a 90).
//  - desde / hasta (AAAA-MM-DD, hora argentina) y dias (0 domingo … 6 sábado): opcionales.
import { formateador } from '../lib/hora.js';
import { z } from '../lib/validar.js';
const diaAr = (d) => formateador('en-CA', {}).format(d);
const diaSemanaAr = (d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(formateador('en-US', { weekday: 'short' }).format(d));
const DIA = /^\d{4}-\d{2}-\d{2}$/;

export const esquemaPromo = z
  .object({
    tipo: z.enum(['precio', 'porcentaje']),
    valor: z.number().positive().max(1e10),
    desde: z.string().regex(DIA).nullish(),
    hasta: z.string().regex(DIA).nullish(),
    dias: z.array(z.number().int().min(0).max(6)).max(7).nullish(),
    etiqueta: z.string().trim().max(24).nullish(),
  })
  .refine((p) => p.tipo !== 'porcentaje' || p.valor <= 90, { message: 'El descuento va de 1 % a 90 %', path: ['valor'] })
  .refine((p) => !p.desde || !p.hasta || p.desde <= p.hasta, { message: 'La fecha de fin es antes que la de inicio', path: ['hasta'] });

/** La promo de ese servicio, si vale en ese momento (o, sin `cuando`, si vale hoy o más adelante). */
export function promoDe(promos, servicioId, cuando = new Date()) {
  const p = promos?.[servicioId];
  if (!p) return null;
  const dia = diaAr(cuando);
  if (p.hasta && dia > p.hasta) return null;
  if (p.desde && dia < p.desde) return null;
  if (p.dias?.length && !p.dias.includes(diaSemanaAr(cuando))) return null;
  return p;
}

/**
 * La promo para mostrar (página, bot): la que todavía no venció, aunque hoy no
 * sea uno de sus días o empiece más adelante (se aclara con cuandoVale).
 */
export function promoParaMostrar(promos, servicioId, ahora = new Date()) {
  const p = promos?.[servicioId];
  if (!p) return null;
  if (p.hasta && diaAr(ahora) > p.hasta) return null;
  return p;
}

/** El precio con la promo aplicada, o null si no hay promo o no hay precio. */
export function precioConPromo(precio, promo) {
  const base = Number(precio);
  if (!promo || !(base > 0)) return null;
  const final = promo.tipo === 'precio' ? Number(promo.valor) : Math.round(base * (1 - Number(promo.valor) / 100));
  return final > 0 && final < base ? final : null;
}

/** Lo que se muestra: "Promo", "-20 %" o la etiqueta propia. */
export function etiquetaDe(promo, precio) {
  if (promo?.etiqueta?.trim()) return promo.etiqueta.trim();
  if (promo?.tipo === 'porcentaje') return `-${promo.valor} %`;
  const final = precioConPromo(precio, promo);
  return final ? `-${Math.round((1 - final / Number(precio)) * 100)} %` : 'Promo';
}

const NOMBRES_DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

/** Cuándo vale, en palabras: "los martes y miércoles, hasta el 31/10". */
export function cuandoVale(promo) {
  const partes = [];
  if (promo?.dias?.length && promo.dias.length < 7) {
    const n = promo.dias.map((d) => NOMBRES_DIAS[d]);
    partes.push(`los ${n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}` : n[0]}`);
  }
  const corto = (d) => d.split('-').reverse().slice(0, 2).join('/');
  if (promo?.desde && promo?.hasta) partes.push(`del ${corto(promo.desde)} al ${corto(promo.hasta)}`);
  else if (promo?.hasta) partes.push(`hasta el ${corto(promo.hasta)}`);
  else if (promo?.desde) partes.push(`desde el ${corto(promo.desde)}`);
  return partes.join(', ');
}
