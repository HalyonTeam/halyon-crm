// P6 · Pipo a la mañana en Hoy (decidido por Maxi el 10/10): dos o tres líneas con lo más
// importante del día ("Hoy tenés 6 turnos y 2 huecos a la tarde. Sofía no viene hace 45 días:
// ¿le escribo?"). Se arma una vez por día y por persona, y queda guardado en sus avisos
// (team_members.avisos.pipo_manana). Si no hay nada que contar, no gasta IA.
import { MARCA } from '../config.js';
import { idioma } from '../lib/pais.js';
import { supabase } from '../db.js';
import { diaLocal as diaDeLaZona, horaLocal } from '../lib/hora.js';
import { chat } from './ia.js';

export const diaLocal = (ahora = new Date()) => diaDeLaZona(ahora);

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que vale la pena contar hoy, en renglones cortos (sin IA). `volver`: { nombre, aviso } o null. */
export function hechosDeHoy(h, volver = null) {
  const hechos = [];
  const r = h?.tu_dia?.resumen ?? null;
  const tipo = h?.perfil?.tipo ?? null;
  if (h?.perfil?.turnos && r) {
    if (tipo === 'clases') {
      if (r.cantidad) hechos.push(`Hoy hay ${plural(r.cantidad, 'clase', 'clases')} con ${plural(r.anotados ?? 0, 'anotado', 'anotados')}${r.lugares_libres ? ` y quedan ${plural(r.lugares_libres, 'lugar libre', 'lugares libres')}` : ''}.`);
    } else if (tipo === 'gastronomia') {
      if (r.cantidad) hechos.push(`Hoy hay ${plural(r.cantidad, 'reserva', 'reservas')} (${plural(r.personas ?? 0, 'persona', 'personas')}).`);
    } else if (r.cantidad || Number(r.huecos) > 0) {
      // 14/10: huecos es un número (antes se esperaba una lista y nunca se decía)
      const huecos = Array.isArray(r.huecos) ? r.huecos.length : Number(r.huecos) || 0;
      hechos.push(`Hoy tenés ${plural(r.cantidad ?? 0, 'turno', 'turnos')}${huecos ? ` y ${plural(huecos, 'hueco libre', 'huecos libres')}` : ''}.`);
    }
  }
  // 14/10: lo mismo que la tarjeta "Por confirmar" de Hoy (todos los que vienen y las clases fijas), no solo los de hoy
  const porConfirmar = h?.perfil?.turnos ? (h?.turnos?.por_confirmar ?? r?.por_confirmar ?? 0) : 0;
  if (porConfirmar) hechos.push(`${plural(porConfirmar, 'queda sin confirmar', 'quedan sin confirmar')}.`);
  // CV-170: los pedidos
  const pe = h?.pedidos;
  if (pe?.cuantos_para_confirmar) hechos.push(`${plural(pe.cuantos_para_confirmar, 'pedido espera', 'pedidos esperan')} que lo${pe.cuantos_para_confirmar === 1 ? '' : 's'} confirmes.`);
  if (pe?.atrasados) hechos.push(`${plural(pe.atrasados, 'pedido está atrasado', 'pedidos están atrasados')}.`);
  else if (pe?.en_curso && !pe.cuantos_para_confirmar) hechos.push(`Tenés ${plural(pe.en_curso, 'pedido en curso', 'pedidos en curso')}.`);
  const reuniones = (h?.reuniones ?? []).length;
  if (reuniones) hechos.push(`Tenés ${plural(reuniones, 'reunión', 'reuniones')} hoy.`);
  const esperan = h?.esperan ?? [];
  // 14/10: el nombre como en Hoy (nunca "ig:…")
  const ejemplo = esperan[0]?.contact?.name ?? esperan[0]?.nombre_sugerido ?? null;
  if (esperan.length) hechos.push(`${plural(esperan.length, 'cliente espera', 'clientes esperan')} tu respuesta${ejemplo ? ` (por ejemplo, ${ejemplo})` : ''}.`);
  const vencidas = h?.tareas?.vencidas?.length ?? 0;
  if (vencidas) hechos.push(`${plural(vencidas, 'tarea quedó vencida', 'tareas quedaron vencidas')}.`);
  const atrasadas = h?.oportunidades?.cuantos?.atrasadas ?? h?.oportunidades?.atrasadas?.length ?? 0;
  if (atrasadas) hechos.push(`${plural(atrasadas, 'oportunidad tiene', 'oportunidades tienen')} el próximo paso atrasado.`);
  if (volver?.nombre) hechos.push(`${volver.nombre} ${volver.aviso ? volver.aviso.charAt(0).toLowerCase() + volver.aviso.slice(1) : 'hace rato que no viene'}: ¿le escribo?`);
  return hechos;
}

/** Saca el formato (asteriscos, numerales, guiones al inicio) y lo deja en un párrafo corto. */
export function limpiarTexto(t) {
  return String(t ?? '')
    .replace(/[*_#`>]/g, '')
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

/**
 * El texto de hoy para esta persona: el guardado si ya se armó hoy; si no, se arma
 * (con IA si hay algo que contar) y se guarda. `armar`: devuelve { hechos, nombre }; solo se
 * llama si hoy todavía no se armó (así abrir Hoy no recalcula todo cada vez).
 */
export async function pipoDeLaManana({ ws, user, armar, ahora = new Date() }) {
  const dia = diaLocal(ahora);
  if (!user.memberId) return { ok: true, dia, texto: null };
  const { data: yo } = await supabase.from('team_members').select('avisos').eq('id', user.memberId).eq('workspace_id', ws).maybeSingle();
  const guardado = yo?.avisos?.pipo_manana;
  if (guardado?.dia === dia && guardado.texto) return { ok: true, dia, texto: guardado.texto, hora: guardado.hora ?? null, guardado: true };
  const { hechos, nombre = null } = await armar();
  // 14/10: se arma una vez por día; la app muestra a qué hora (los números de al lado son en vivo)
  const hora = horaLocal(ahora);

  let texto;
  if (!hechos.length) {
    // Nada para contar: sin IA
    texto = 'Hoy viene tranquilo: no hay nada urgente. Buen momento para escribirle a alguien que hace rato no viene o para ordenar tus tareas.';
  } else {
    const msg = await chat({
      workspaceId: ws,
      uso: 'pipo_manana',
      canal: null,
      maxTokens: 220,
      mensajes: [
        {
          role: 'system',
          content:
            `Sos Pipo, el asistente de ${MARCA.nombre}. Escribile a la persona que atiende el negocio un resumen de su día, en ${idioma()}, cálido y directo. Dos o tres frases cortas, en un solo párrafo, sin saludo largo, sin listas, sin asteriscos ni emojis. Usá solo los datos que te paso: no inventes nada. Empezá por lo más importante y, si hay alguien para recuperar, terminá ofreciendo escribirle.`,
        },
        { role: 'user', content: `${nombre ? `Se llama ${nombre}. ` : ''}Lo de hoy:\n${hechos.map((x) => `- ${x}`).join('\n')}` },
      ],
      simular: () => ({ role: 'assistant', content: hechos.slice(0, 3).join(' ') }),
    });
    texto = limpiarTexto(msg.content) || hechos.slice(0, 3).join(' ');
  }
  await supabase
    .from('team_members')
    .update({ avisos: { ...(yo?.avisos ?? {}), pipo_manana: { dia, texto, hora } } })
    .eq('id', user.memberId)
    .eq('workspace_id', ws);
  return { ok: true, dia, texto, hora };
}
