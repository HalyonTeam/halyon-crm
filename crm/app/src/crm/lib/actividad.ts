import type { ApiActividad, TextosRubro } from '@/lib/crm-api';
import { cuando } from '@/lib/formato';
import { etapaPorId, etapasDe, type Etapa } from './embudo';
import { mayuscula, TEXTOS_VENTAS } from './rubro';

// Por dónde lo hizo el cliente: la página o el chat (WhatsApp, Instagram o Facebook, donde atiende el agente)
const RED: Record<string, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook' };
const porDondeTexto = (origen: string | undefined) => (origen === 'web' ? 'desde la página' : origen && RED[origen] ? `por ${RED[origen]}` : origen === 'cliente' ? 'lo hizo el cliente' : origen === 'automatico' ? 'solo (pasó el horario sin ausencia)' : '');
/** "Sacó" si lo hizo el cliente (por la página o WhatsApp), "Se agendó" si lo cargó el equipo. */
const porDonde = (origen: string | undefined, elCliente: string, elEquipo: string) => (origen === 'web' || (!!origen && !!RED[origen]) ? `${elCliente} ${porDondeTexto(origen)}` : elEquipo);

/** Cómo se cuenta cada cosa que pasó (historial de contactos y oportunidades). */
export function textoActividad(
  a: ApiActividad,
  oportunidades: { id: string; title: string }[] = [],
  etapas: Etapa[] = etapasDe(null),
  t: TextosRubro = TEXTOS_VENTAS,
): string | null {
  const Cita = mayuscula(t.reunion);
  const d = a.detalle as Record<string, string | undefined>;
  const lead = oportunidades.find((l) => l.id === a.lead_id);
  const de = lead ? ` en "${lead.title}"` : '';
  switch (a.tipo) {
    case 'contacto_creado':
      return d.origen === 'whatsapp'
        ? 'Escribió por primera vez por WhatsApp'
        : `Se creó el ${t.contacto}`;
    case 'oportunidad_creada':
      return `${mayuscula(t.oportunidad)} nueva${lead ? `: ${lead.title}` : ''}`;
    case 'etapa': {
      const a2 = etapaPorId(d.a, etapas);
      if (a2.tipo === 'perdida')
        return `Se descartó${de}${d.motivo ? `: ${d.motivo}` : ''}`;
      if (a2.tipo === 'ganada') return `${t.venta === 'venta' ? 'Se ganó' : `${mayuscula(t.venta)} cerrada`}${de}`;
      return `Pasó de ${etapaPorId(d.de, etapas).nombre} a ${a2.nombre}${de}`;
    }
    case 'semaforo':
      return d.a ? `Semáforo en ${d.a}${de}` : `Se sacó el semáforo${de}`;
    case 'proximo_paso':
      return d.a
        ? `Próximo paso: ${d.a}${d.fecha ? `, ${cuando(d.fecha)}` : ''}`
        : `Hecho: ${d.hecho ?? 'el paso anterior'}`;
    case 'reunion':
      if (d.estado === 'hecha') return `${Cita} hecha: ${d.titulo ?? ''}`;
      if (d.estado === 'no_vino') return `No vino a la ${t.reunion}: ${d.titulo ?? ''}`;
      if (d.estado === 'cancelada') return `${Cita} cancelada: ${d.titulo ?? ''}`;
      return `${Cita} ${d.movida ? 'movida' : 'agendada'}: ${d.titulo ?? ''}${d.inicio ? `, ${cuando(d.inicio)}` : ''}`;
    case 'tarea':
      return d.hecha
        ? `Tarea hecha: ${d.titulo ?? ''}`
        : `Tarea nueva: ${d.titulo ?? ''}`;
    case 'proyecto':
      return d.a
        ? `${mayuscula(t.proyecto)} "${d.nombre ?? ''}" pasó a ${d.a}`
        : `Se cargó ${t.proyecto === 'propiedad' ? 'la propiedad' : `el ${t.proyecto}`} "${d.nombre ?? ''}"`;
    case 'bot':
      return `El agente ${d.resumen ?? 'respondió'}`;
    // Turnos y reservas (antes se veía la palabra suelta "turno")
    case 'turno':
      return `${porDonde(d.origen, 'Sacó', 'Se agendó')} un turno${d.servicio ? ` de ${d.servicio}` : ''}${d.inicio ? `, ${cuando(d.inicio)}` : ''}`;
    case 'turno_estado':
      // "Vino" es la palabra de toda la app (Bloque 17); lo viejo decía "atendido"
      if (d.estado === 'vino' || d.estado === 'atendido') return `Vino al turno${d.inicio ? ` (${cuando(d.inicio)})` : ''}${d.origen ? `, ${porDondeTexto(d.origen)}` : ''}`;
      return `Turno ${d.estado ?? 'actualizado'}${d.inicio ? ` (${cuando(d.inicio)})` : ''}${d.origen ? `, ${porDondeTexto(d.origen)}` : ''}`;
    case 'turno_movido':
      return `Turno movido${d.de && d.a ? `: de ${cuando(d.de)} a ${cuando(d.a)}` : ''}${d.origen ? `, ${porDondeTexto(d.origen)}` : ''}`;
    case 'reserva':
      return `${porDonde(d.origen, 'Reservó', 'Se reservó')} ${d.mesa ? `la ${d.mesa}` : 'una mesa'}${d.personas ? ` para ${d.personas}` : ''}${d.inicio ? `, ${cuando(d.inicio)}` : ''}`;
    case 'reserva_estado':
      if (d.estado === 'vinieron' || d.estado === 'atendida') return `Vinieron a la reserva${d.inicio ? ` (${cuando(d.inicio)})` : ''}${d.origen ? `, ${porDondeTexto(d.origen)}` : ''}`;
      return `Reserva ${d.estado ?? 'actualizada'}${d.inicio ? ` (${cuando(d.inicio)})` : ''}${d.origen ? `, ${porDondeTexto(d.origen)}` : ''}`;
    case 'fidelidad':
      if (d.accion === 'canje') return `Canjeó su premio: ${d.premio ?? ''}`.trim();
      if (d.accion === 'gift_card') return `Recibió una gift card (${d.codigo ?? ''})`;
      if (d.accion === 'gift_card_usada') return `Usó su gift card (${d.codigo ?? ''})`;
      return `${d.accion === 'resto' ? 'Se le restó' : 'Sumó'} ${d.cantidad ?? ''} ${d.unidad ?? ''} en su tarjeta`.replace(/\s+/g, ' ');
    case 'preferencias':
      return 'Se actualizó qué le gusta';
    // Avisos al cliente por WhatsApp (Bloque 15: T5 y T15)
    case 'aviso_cliente': {
      const por = d.por === 'plantilla' ? ' (con plantilla)' : '';
      if (d.aviso === 'confirmacion') return `Se le confirmó por WhatsApp${por}`;
      if (d.aviso === 'pedido_recibido') return 'Escribió por WhatsApp por su pedido: se le avisó que se lo confirman';
      if (d.aviso === 'cambio') return `Se le avisó el cambio por WhatsApp${por}`;
      if (d.aviso === 'cancelacion') return `Se le avisó la cancelación por WhatsApp${por}`;
      if (d.aviso === 'sello') return `Se le avisó por WhatsApp lo que sumó en su tarjeta${por}`;
      if (d.aviso === 'codigo_otro_telefono') return `Escribieron por WhatsApp con el código ${d.codigo ?? ''} desde otro teléfono: no se le confirmó nada`.replace(/\s+/g, ' ');
      return 'Se le escribió por WhatsApp';
    }
    // Lo que hizo Pipo, unir dos contactos y borrar un mensaje (antes se veía la palabra suelta)
    case 'pipo':
    {
      const campos = (a.detalle as { campos?: unknown }).campos;
      const cuales = Array.isArray(campos) ? campos.filter((c) => typeof c === 'string').map((c) => (c as string).replace(/_/g, ' ')).join(', ') : '';
      return `Pipo ${d.resumen ?? 'ayudó con este contacto'}${cuales ? `: ${cuales}` : ''}`;
    }
    case 'fusion':
      return `Se unió con otro contacto${d.con ? `: ${d.con}` : ''}`;
    case 'mensaje_borrado':
      return 'Se borró un mensaje de la charla';
    // CV-123: el mail fue a la papelera de la casilla
    case 'mail_borrado':
      return Number(d.mails) === 1 ? 'Se borró un mail (quedó en la papelera de la casilla)' : 'Se borraron mails (quedaron en la papelera de la casilla)';
    case 'nota':
      return null; // las notas se muestran enteras
    default:
      // Un movimiento que la app todavía no conoce: mejor algo entendible que una palabra interna
      return 'Hubo un movimiento';
  }
}
