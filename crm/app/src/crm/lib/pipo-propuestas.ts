/**
 * Acciones de Pipo con "Confirmar" (P3, Bloque 17). Pipo propone y la persona
 * toca Confirmar: recién ahí la app manda los datos (corregidos si hizo
 * falta) a la MISMA ruta que usa la pantalla de siempre. Así cada acción
 * tiene los permisos de siempre, y si algo falla no queda nada a medias.
 */
import {
  contactsApi,
  leadsApi,
  pedidosApi,
  notasApi,
  reunionesApi,
  salonApi,
  tasksApi,
  turnosApi,
  type PropuestaPipo,
} from '@/lib/crm-api';

/** Cómo quedó cada propuesta en la charla con Pipo. */
export type EstadoPropuesta = 'hecha' | 'descartada';

/** Qué dice el botón de confirmar según la acción. */
export const BOTON: Record<PropuestaPipo['tipo'], string> = {
  tarea: 'Confirmar la tarea',
  nota: 'Confirmar la nota',
  etapa: 'Confirmar el cambio de etapa',
  proximo_paso: 'Confirmar el próximo paso',
  cita: 'Confirmar y agendar',
  turno: 'Confirmar el turno',
  clase: 'Confirmar y anotar',
  reserva: 'Confirmar la reserva',
  contacto: 'Confirmar y cargar',
  respuesta: 'Usar en la respuesta',
  pedido: 'Confirmar y cargar el pedido',
  estado_pedido: 'Confirmar el cambio',
};

/** Título de la tarjeta. */
export const TITULO: Record<PropuestaPipo['tipo'], string> = {
  tarea: 'Tarea nueva',
  nota: 'Nota interna',
  etapa: 'Mover de etapa',
  proximo_paso: 'Próximo paso',
  cita: 'Agendar',
  turno: 'Turno nuevo',
  clase: 'Anotar en una clase',
  reserva: 'Reserva de mesa',
  contacto: 'Contacto nuevo',
  respuesta: 'Respuesta propuesta',
  pedido: 'Pedido nuevo',
  estado_pedido: 'Mover un pedido',
};

/** ISO → "AAAA-MM-DDTHH:MM" en la hora del navegador (para <input type="datetime-local">). */
export function aLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "AAAA-MM-DDTHH:MM" (hora del navegador) → ISO, o null. */
export function deLocal(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Qué falta completar antes de confirmar (null si está todo). */
export function faltaAlgo(p: PropuestaPipo): string | null {
  switch (p.tipo) {
    case 'tarea':
      return p.datos.title.trim() ? null : 'Escribí qué hay que hacer.';
    case 'nota':
      return p.datos.texto.trim() ? null : 'Escribí la nota.';
    case 'etapa': {
      const destino = p.extra.etapas.find((e) => e.id === p.datos.stage);
      if (!destino) return 'Elegí la etapa.';
      return destino.tipo === 'perdida' && !p.datos.motivo_descarte?.trim() ? 'Contá por qué se descarta.' : null;
    }
    case 'proximo_paso':
      return p.datos.proxima_accion.trim() ? null : 'Escribí el próximo paso.';
    case 'cita':
      return !p.datos.titulo.trim() ? 'Poné un título.' : new Date(p.datos.inicio).getTime() < Date.now() ? 'Ese horario ya pasó.' : null;
    case 'turno':
    case 'clase':
    case 'reserva':
      return p.datos.inicio ? null : 'Elegí el horario.';
    case 'contacto':
      return p.datos.name.trim() ? null : 'Escribí el nombre.';
    case 'respuesta':
      return p.datos.texto.trim() ? null : 'La respuesta está vacía.';
    case 'pedido':
      if (!p.datos.items.some((i) => i.cantidad > 0)) return 'El pedido no tiene productos.';
      return p.datos.entrega === 'envio' && !p.datos.direccion?.trim() ? 'Falta la dirección del envío.' : null;
    case 'estado_pedido':
      return null;
  }
}

/** Lo que se muestra cuando ya quedó hecha, con un link para ir a verla. */
export interface Hecho {
  texto: string;
  link?: string;
}

/**
 * Confirma: manda los datos a la ruta de siempre. Tira el error de la API
 * (sin permiso, horario ocupado…) para mostrarlo en la tarjeta. La
 * "respuesta" no pasa por acá: va al cuadro para escribir de la charla.
 */
/** El día (AAAA-MM-DD, hora de Argentina) de un instante, para abrir la agenda en ese día. */
// 14/10: el día del navegador (el de quien usa el CRM, que es el del negocio)
const diaDe = (iso: string) => new Date(iso).toLocaleDateString('sv-SE');

export async function confirmarPropuesta(p: PropuestaPipo): Promise<Hecho> {
  switch (p.tipo) {
    case 'tarea': {
      const t = await tasksApi.create(p.datos);
      // 14/10: el link abre lo que se creó (antes llevaba a la lista)
      return { texto: `Tarea anotada: ${t.title}`, link: `/crm/tareas?tarea=${t.id}` };
    }
    case 'nota':
      await notasApi.create(p.datos);
      return { texto: `Nota guardada en ${p.extra.contacto}`, link: `/crm/contactos/${p.datos.contact_id}` };
    case 'etapa': {
      const l = await leadsApi.update(p.extra.oportunidad_id, p.datos.motivo_descarte ? p.datos : { stage: p.datos.stage });
      const etapa = p.extra.etapas.find((e) => e.id === l.stage)?.nombre ?? l.stage;
      return { texto: `"${p.extra.oportunidad}" quedó en ${etapa}`, link: `/crm/embudo?oportunidad=${p.extra.oportunidad_id}` };
    }
    case 'proximo_paso':
      await leadsApi.update(p.extra.oportunidad_id, p.datos);
      return { texto: `Próximo paso de "${p.extra.oportunidad}": ${p.datos.proxima_accion}`, link: `/crm/embudo?oportunidad=${p.extra.oportunidad_id}` };
    case 'cita': {
      const r = await reunionesApi.create(p.datos);
      return { texto: `${p.extra.cita === 'visita' ? 'Visita agendada' : 'Reunión agendada'}: ${r.reunion.titulo}`, link: '/crm/agenda' };
    }
    case 'turno':
    case 'clase':
    {
      const t = await turnosApi.crear({ servicio_id: p.datos.servicio_id, inicio: p.datos.inicio, contacto_id: p.datos.contacto_id, ...(p.datos.nombre ? { nombre: p.datos.nombre } : {}) });
      // 14/10: la agenda abre en el día del turno y con el turno abierto (antes abría hoy y un turno de mañana no se veía)
      return { texto: p.tipo === 'clase' ? `Anotado en ${p.extra.servicio}` : `Turno dado: ${p.extra.servicio}`, link: `/crm/turnos?dia=${diaDe(p.datos.inicio)}${t?.id ? `&turno=${t.id}` : ''}` };
    }
    case 'reserva':
    {
      const r = await salonApi.reservar({ inicio: p.datos.inicio, personas: p.datos.personas, contacto_id: p.datos.contacto_id, ...(p.datos.nombre ? { nombre: p.datos.nombre } : {}) });
      return { texto: `Mesa reservada para ${p.datos.personas}`, link: `/crm/turnos?dia=${diaDe(p.datos.inicio)}${r?.id ? `&reserva=${r.id}` : ''}` };
    }
    case 'contacto': {
      const c = await contactsApi.create(p.datos);
      return { texto: `${c.name} quedó cargado`, link: `/crm/contactos/${c.id}` };
    }
    case 'respuesta':
      return { texto: 'Quedó en el cuadro para escribir. Revisala y mandala vos.' };
    case 'pedido': {
      const r = await pedidosApi.create({ ...p.datos, items: p.datos.items.filter((i) => i.cantidad > 0) });
      return { texto: `Pedido #${r.pedido.numero} cargado${r.aviso?.enviado ? ' y le avisamos al cliente' : ''}`, link: `/crm/pedidos?pedido=${r.pedido.id}` };
    }
    case 'estado_pedido': {
      const r = await pedidosApi.estado(p.extra.pedido_id, p.datos.estado, { motivo: p.datos.motivo });
      return { texto: `Pedido #${p.extra.numero}: ${p.extra.a.toLowerCase()}${r.aviso?.enviado ? ' (le avisamos al cliente)' : ''}`, link: `/crm/pedidos?pedido=${p.extra.pedido_id}` };
    }
  }
}

/** "hoy", "mañana", "en 3 días", "la semana que viene" → ese día a las 10 (hora del navegador). */
export function fechaDeCuando(cuando: string | null | undefined, ahora = new Date()): string {
  const dias = cuando === 'hoy' ? 0 : cuando === 'en 3 días' ? 3 : cuando === 'la semana que viene' ? 7 : 1;
  const d = new Date(ahora);
  d.setDate(d.getDate() + dias);
  d.setHours(10, 0, 0, 0);
  // Hoy ya pasadas las 10: en una hora
  if (d.getTime() < ahora.getTime()) return new Date(ahora.getTime() + 60 * 60_000).toISOString();
  return d.toISOString();
}
