/**
 * Los números de las tarjetas de Hoy, sacados del dibujo para que se puedan
 * probar (y para que el Hoy rediseñado use los mismos).
 */

/**
 * A3: la tarjeta de tareas. El número grande y la leyenda tienen que sumar lo
 * mismo: si hay atrasadas, el título dice "Tareas pendientes" (las atrasadas
 * más las de hoy) y las atrasadas van aparte; si no, "Tareas para hoy".
 */
export function tarjetaDeTareas(t: { vencidas: number; hoy: number }): { titulo: string; valor: number; atrasadas: number; paraHoy: number } {
  const valor = t.vencidas + t.hoy;
  return { titulo: t.vencidas > 0 ? 'Tareas pendientes' : 'Tareas para hoy', valor, atrasadas: t.vencidas, paraHoy: t.hoy };
}

/**
 * T2: la tarjeta de asistencia de los últimos 7 días. "Vinieron todos" solo
 * si no queda ninguno sin marcar; si quedan, "N sin marcar" (pendiente). Lo
 * pedido y nunca confirmado ya no suma (lo resta la API).
 */
export function notaDeAsistencia(n: { turnos_semana?: number; no_vinieron_semana?: number; sin_marcar_semana?: number }): { texto: string | undefined; tono: 'rojo' | 'ambar' | 'verde' } {
  const total = n.turnos_semana ?? 0;
  const faltaron = n.no_vinieron_semana ?? 0;
  const sinMarcar = n.sin_marcar_semana ?? 0;
  const partes = [faltaron ? `${faltaron} ${faltaron === 1 ? 'no vino' : 'no vinieron'}` : null, sinMarcar ? `${sinMarcar} sin marcar` : null].filter(Boolean) as string[];
  if (partes.length) return { texto: partes.join(' · '), tono: faltaron ? 'rojo' : 'ambar' };
  return { texto: total > 0 ? 'Vinieron todos' : undefined, tono: 'verde' };
}

/** CV-144: una de las cuatro tarjetas de arriba de Hoy. */
export interface NumeroDeHoy {
  id: string;
  titulo: string;
  valor: number;
  /** Leyenda chica debajo del número. */
  nota: string;
  /** rojo = alguien espera o algo se atrasó; ámbar = pide atención; gris = informativo. Con 0 queda gris. */
  tono: 'rojo' | 'ambar' | 'gris';
  link: string;
}

type DatosNumeros = {
  esperan: { id: string; canal?: string }[];
  tareas: { vencidas: unknown[]; hoy: unknown[] };
  oportunidades: { sin_paso: { id: string }[]; quietas: { id: string }[]; atrasadas?: { id: string }[]; cuantos?: { atrasadas: number; sin_paso: number; quietas: number } };
  turnos?: { hoy: { status: string; start_at?: string; service?: { name?: string | null } | null }[]; por_confirmar: number; solo_mios?: boolean } | null;
  graficos?: { tareas?: { hechas_hoy: number } } | null;
  /** CV-170/176: solo si la empresa tiene Pedidos prendido. */
  pedidos?: { en_curso: number; cuantos_para_confirmar: number; atrasados: number } | null;
};

/**
 * CV-144 (referencia HeyBrisa, 11/10): siempre cuatro tarjetas, las mismas
 * todos los días, con lo que espera según el rubro. Con 0, la tarjeta dice
 * que está al día (gris), así se aprende dónde mirar.
 */
export function numerosDeHoy(
  d: DatosNumeros,
  o: { rubro: 'ventas' | 'inmobiliaria' | 'turnos'; linkEsperan: string; uno?: string; varios?: string; equipo?: boolean },
): NumeroDeHoy[] {
  const n = (valor: number, tono: NumeroDeHoy['tono']) => (valor > 0 ? tono : 'gris');
  const esperan = d.esperan.length;
  // 14/10: chats y mails mezclados (con los mails prendidos en Hoy): se dice cuántos de cada uno, porque van a lugares distintos
  const mails = d.esperan.filter((c) => c.canal === 'email').length;
  const tarjetaEsperan: NumeroDeHoy = {
    id: 'esperan',
    titulo: 'Esperan respuesta',
    valor: esperan,
    nota: mails && mails < esperan ? `${esperan - mails} ${esperan - mails === 1 ? 'chat' : 'chats'} · ${mails} ${mails === 1 ? 'mail' : 'mails'}` : esperan ? (esperan === 1 ? 'un cliente te escribió' : 'clientes te escribieron') : 'nadie espera',
    tono: n(esperan, 'rojo'),
    link: o.linkEsperan,
  };
  // 14/10: con "Todo el equipo", las listas abren igual (si no, el número no coincidía)
  const eq = o.equipo ? '&equipo=1' : '';
  const vencidas = d.tareas.vencidas.length;
  const tarjetaVencidas: NumeroDeHoy = { id: 'vencidas', titulo: 'Vencidas', valor: vencidas, nota: vencidas ? (vencidas === 1 ? 'tarea atrasada' : 'tareas atrasadas') : 'vas al día', tono: n(vencidas, 'rojo'), link: `/crm/tareas?filtro=vencidas${eq}` };
  // Hoy con Pedidos (Maxi, 12/10): los pedidos en curso siempre a la vista
  const pe = d.pedidos;
  const tarjetaPedidos: NumeroDeHoy | null = pe
    ? {
        id: 'pedidos',
        titulo: 'Pedidos en curso',
        valor: pe.en_curso,
        nota: pe.atrasados ? (pe.atrasados === 1 ? '1 atrasado' : `${pe.atrasados} atrasados`) : pe.en_curso ? 'en preparación o por entregar' : 'nada pendiente',
        tono: pe.atrasados ? 'rojo' : 'gris',
        link: '/crm/pedidos',
      }
    : null;
  if (o.rubro === 'turnos') {
    const varios = o.varios ?? 'turnos';
    const delDia = (d.turnos?.hoy ?? []).filter((t) => t.status !== 'cancelled');
    // 14/10: en clases, cada alumno anotado es un turno; la tarjeta cuenta las clases (servicio y hora), como la pantalla de Clases
    const esClases = varios === 'clases';
    const deHoy = esClases ? new Set(delDia.map((t) => `${t.service?.name ?? ''}|${t.start_at ?? ''}`)).size : delDia.length;
    const notaHoy = deHoy ? (esClases ? `${delDia.length} ${delDia.length === 1 ? 'anotado' : 'anotados'}` : 'en la agenda') : 'agenda libre';
    // Con "Lo mío" y una ficha propia, son los suyos (la agenda muestra todos)
    const tituloHoy = `${d.turnos?.solo_mios ? 'Tus ' : ''}${d.turnos?.solo_mios ? varios : varios.charAt(0).toUpperCase() + varios.slice(1)} de hoy`;
    const pc = d.turnos?.por_confirmar ?? 0;
    if (pe && tarjetaPedidos) {
      // CV-176: un restaurante de reservas con Pedidos. "Por confirmar" junta las dos cosas
      // y las tareas vencidas pasan a la tira de avisos (siguen siendo cuatro tarjetas).
      const pp = pe.cuantos_para_confirmar;
      const partes = [pc ? `${pc} ${pc === 1 ? o.uno ?? 'turno' : varios}` : null, pp ? `${pp} ${pp === 1 ? 'pedido' : 'pedidos'}` : null].filter(Boolean);
      return [
        { id: 'hoy', titulo: tituloHoy, valor: deHoy, nota: notaHoy, tono: 'gris', link: '/crm/turnos' },
        tarjetaPedidos,
        { id: 'confirmar', titulo: 'Por confirmar', valor: pc + pp, nota: partes.length ? partes.join(' · ') : 'todo confirmado', tono: n(pc + pp, 'ambar'), link: pp > pc ? '/crm/pedidos' : '/crm/turnos' },
        tarjetaEsperan,
      ];
    }
    return [
      { id: 'hoy', titulo: tituloHoy, valor: deHoy, nota: notaHoy, tono: 'gris', link: '/crm/turnos' },
      { id: 'confirmar', titulo: 'Por confirmar', valor: pc, nota: pc ? 'esperan tu OK' : 'todo confirmado', tono: n(pc, 'ambar'), link: '/crm/turnos' },
      tarjetaEsperan,
      tarjetaVencidas,
    ];
  }
  if (pe && tarjetaPedidos && o.rubro === 'ventas') {
    // Un comercio con Pedidos: los pedidos van primero (el embudo no es su día a día)
    const pp = pe.cuantos_para_confirmar;
    return [
      tarjetaPedidos,
      { id: 'confirmar', titulo: 'Por confirmar', valor: pp, nota: pp ? (pp === 1 ? 'un pedido espera tu OK' : 'pedidos esperan tu OK') : 'todo confirmado', tono: n(pp, 'ambar'), link: '/crm/pedidos' },
      tarjetaEsperan,
      tarjetaVencidas,
    ];
  }
  const paraHoy = d.tareas.hoy.length;
  // Sin próximo paso o con el paso atrasado (y en inmobiliaria, las quietas), sin contar dos veces la misma.
  // 14/10: lleva a "Para poner al día" del embudo, que cuenta lo mismo (en inmobiliaria, también las quietas)
  const frias = [...d.oportunidades.sin_paso, ...(d.oportunidades.atrasadas ?? []), ...(o.rubro === 'inmobiliaria' ? d.oportunidades.quietas : [])];
  // 14/10: las listas llegan cortadas en 20; las cantidades completas (los grupos no se pisan)
  const c = d.oportunidades.cuantos;
  const sinSeguimiento = c ? c.sin_paso + c.atrasadas + (o.rubro === 'inmobiliaria' ? c.quietas : 0) : new Set(frias.map((x) => x.id)).size;
  return [
    tarjetaEsperan,
    tarjetaVencidas,
    { id: 'para-hoy', titulo: 'Para hoy', valor: paraHoy, nota: paraHoy ? (paraHoy === 1 ? 'tarea agendada' : 'tareas agendadas') : 'nada agendado', tono: 'gris', link: `/crm/tareas?filtro=hoy${eq}` },
    { id: 'seguimiento', titulo: 'Sin seguimiento', valor: sinSeguimiento, nota: sinSeguimiento ? 'sin paso o atrasadas' : 'todas en marcha', tono: n(sinSeguimiento, 'ambar'), link: `/crm/embudo?poner=1${o.equipo ? '' : '&responsable=mio'}` },
  ];
}
