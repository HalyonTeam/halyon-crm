/**
 * El saludo de Hoy (PR-9): "Buen día, Lucía. Hay 3 cosas que necesitan tu
 * atención" y, debajo, cada una con su color fijo (PR-10):
 *   rojo  = alguien espera o algo está atrasado,
 *   ámbar = necesita atención (plata sin seguimiento, turnos por confirmar),
 *   gris  = lo que viene en la agenda (informativo, no cuenta como pendiente).
 * Después, el resto de la pantalla.
 */
import type { DatosHoy, TextosRubro } from '@/lib/crm-api';
import { linkEsperan } from '@/crm/lib/link-esperan';
import { hora, monto } from '@/lib/formato';

export type TonoAtencion = 'rojo' | 'ambar' | 'gris';
export interface CosaDelDia {
  id: string;
  tono: TonoAtencion;
  texto: string;
  link: string;
}

export function saludoDeLaHora(ahora: Date = new Date()): string {
  const h = ahora.getHours();
  if (h < 6) return 'Buenas noches';
  if (h < 13) return 'Buen día';
  if (h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

const n1 = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

/** Lo que necesita atención hoy, en orden: primero lo rojo, después lo ámbar y al final la agenda. */
export function cosasDelDia(
  d: DatosHoy,
  // CV-67: `turno` y `turnos` según el tipo de negocio (turno, clase, reserva)
  t: Pick<TextosRubro, 'reunion' | 'oportunidad' | 'oportunidades'> & { turno?: string; turnos?: string },
  ahora: Date = new Date(),
): CosaDelDia[] {
  const uno = t.turno ?? 'turno';
  const varios = t.turnos ?? 'turnos';
  const out: CosaDelDia[] = [];
  const esperan = d.esperan.length;
  if (esperan) {
    const derivadas = d.esperan.filter((c) => c.derivada).length;
    out.push({
      id: 'esperan',
      tono: 'rojo',
      texto: n1(esperan, 'cliente espera respuesta', 'clientes esperan respuesta') + (derivadas ? ` (${n1(derivadas, 'pide', 'piden')} una persona)` : ''),
      link: linkEsperan(d.esperan),
    });
  }
  const vencidas = d.tareas.vencidas.length;
  // 14/10: los links abren las listas con lo mismo que se contó (equipo o lo mío)
  const equipo = (d as { alcance?: string }).alcance === 'equipo';
  if (vencidas) out.push({ id: 'tareas', tono: 'rojo', texto: n1(vencidas, 'tarea atrasada', 'tareas atrasadas'), link: `/crm/tareas?filtro=vencidas${equipo ? '&equipo=1' : ''}` });

  // Lo mismo que "Para poner al día" del embudo (sin paso o atrasadas), que es a donde lleva
  const frias = [...d.oportunidades.atrasadas, ...d.oportunidades.sin_paso];
  const unicas = frias.filter((o, i) => frias.findIndex((x) => x.id === o.id) === i);
  // 14/10: la cantidad completa (las listas llegan cortadas en 20)
  const cuantas = d.oportunidades.cuantos ? d.oportunidades.cuantos.atrasadas + d.oportunidades.cuantos.sin_paso : unicas.length;
  if (cuantas) {
    // Con montos (si el rol los ve): "$850.000 sin seguimiento"; si no, cuántas. El monto, solo si están todas en la lista
    const pesos = cuantas === unicas.length ? unicas.filter((o) => o.monto && (o.moneda ?? 'ARS') === 'ARS').reduce((s, o) => s + Number(o.monto), 0) : 0;
    out.push({
      id: 'plata',
      tono: 'ambar',
      texto: pesos > 0 ? `${monto(pesos)} sin seguimiento` : n1(cuantas, `${t.oportunidad} sin seguimiento`, `${t.oportunidades.toLowerCase()} sin seguimiento`),
      link: `/crm/embudo?poner=1${equipo ? '' : '&responsable=mio'}`,
    });
  }
  const porConfirmar = d.turnos?.por_confirmar ?? 0;
  if (porConfirmar) out.push({ id: 'confirmar', tono: 'ambar', texto: n1(porConfirmar, `${uno} para confirmar`, `${varios} para confirmar`), link: '/crm/turnos' });

  // Lo próximo de la agenda de hoy (informativo)
  const ya = ahora.getTime();
  const proxReunion = d.reuniones.find((r) => new Date(r.fin).getTime() > ya);
  const proxTurno = d.turnos?.hoy.find((x) => new Date(x.end_at).getTime() > ya && !['completed', 'no_show', 'cancelled'].includes(x.status));
  const primero = [proxReunion && { inicio: proxReunion.inicio, texto: `${t.reunion} a las ${hora(proxReunion.inicio)}`, link: '/crm/agenda' }, proxTurno && { inicio: proxTurno.start_at, texto: `${uno} a las ${hora(proxTurno.start_at)}`, link: '/crm/turnos' }]
    .filter((x): x is { inicio: string; texto: string; link: string } => !!x)
    .sort((a, b) => a.inicio.localeCompare(b.inicio))[0];
  if (primero) out.push({ id: 'agenda', tono: 'gris', texto: primero.texto.charAt(0).toUpperCase() + primero.texto.slice(1), link: primero.link });
  return out;
}

/** El titular: cuántas cosas necesitan atención (la agenda no cuenta). */
export function titularDelDia(cosas: CosaDelDia[], opciones: { pasos?: { hechos: number; total: number } | null; ventas?: boolean; tipo?: 'servicios' | 'clases' | 'gastronomia' } = {}): string {
  const pendientes = cosas.filter((c) => c.tono !== 'gris').length;
  if (pendientes === 1) return 'Hay una cosa que necesita tu atención.';
  if (pendientes > 1) return `Hay ${pendientes} cosas que necesitan tu atención.`;
  // A16: cuenta lo hecho, igual que la tarjeta de primeros pasos ("2/7"); antes decía lo que faltaba
  const p = opciones.pasos;
  if (p && p.hechos < p.total) return `Estás al día. Llevás ${p.hechos} de ${p.total} pasos para dejar todo listo.`;
  if (opciones.ventas === false)
    return `Estás al día. Compartí tu página para que ${opciones.tipo === 'clases' ? 'se anoten a tus clases' : opciones.tipo === 'gastronomia' ? 'te reserven mesa' : 'te saquen turno'}.`;
  return 'Estás al día. Buen momento para buscar clientes nuevos.';
}
