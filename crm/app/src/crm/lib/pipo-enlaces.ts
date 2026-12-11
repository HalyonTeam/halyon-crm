/**
 * CV-89 (maqueta de Pipo como agente): las respuestas de Pipo traen botones
 * para ir directo a lo que nombran ("Ver turnos", "Ver chats"). No gasta IA:
 * sale de las palabras de la respuesta, en el orden en que aparecen, y solo
 * con las secciones que la persona tiene en su menú.
 */
export interface EnlacePipo {
  id: string;
  texto: string;
  ruta: string;
}

/** Qué palabras llevan a cada sección del menú (por el id del ítem). */
// 14/10: con el filtro de lo que nombra (antes "Ver tareas" abría todas aunque hablara de las vencidas)
const PALABRAS: { id: string; re: RegExp; texto: (label: string) => string; filtro?: (t: string) => string }[] = [
  { id: 'correo', re: /\b(mails?|correos?|e-?mails?)\b/i, texto: () => 'Ver correo', filtro: (t) => (/sin leer|nuevos?/i.test(t) ? '?carpeta=sin-leer' : '') },
  { id: 'turnos', re: /\b(turnos?|clases?|reservas?)\b/i, texto: (l) => `Ver ${l.toLowerCase()}` },
  { id: 'conversaciones', re: /\b(charlas?|chats?|mensajes?|respond[eé])/i, texto: () => 'Ver chats', filtro: (t) => (/esperan|sin responder|respond[eé]/i.test(t) ? '?filtro=sin-responder' : '') },
  { id: 'tareas', re: /\btareas?\b/i, texto: () => 'Ver tareas', filtro: (t) => (/vencid|atrasad/i.test(t) ? '?filtro=vencidas' : /para hoy|de hoy/i.test(t) ? '?filtro=hoy' : '') },
  { id: 'pedidos', re: /\bpedidos?\b/i, texto: () => 'Ver pedidos' },
  { id: 'embudo', re: /\b(oportunidad(es)?|consultas?|embudo|presupuestos?)\b/i, texto: (l) => `Ver ${l.toLowerCase()}`, filtro: (t) => (/sin (pr[oó]ximo )?paso|atrasad|sin seguimiento/i.test(t) ? '?poner=1' : '') },
  { id: 'agenda', re: /\b(reuni[oó]n(es)?|visitas?|agenda)\b/i, texto: () => 'Ver agenda' },
];

export function enlacesDe(texto: string, menu: { id: string; label: string; path: string }[], maximo = 2): EnlacePipo[] {
  const encontrados = PALABRAS.map((p) => {
    const item = menu.find((m) => m.id === p.id);
    const m = item ? p.re.exec(texto) : null;
    return item && m ? { id: p.id, texto: p.texto(item.label), ruta: `${item.path}${p.filtro?.(texto) ?? ''}`, donde: m.index } : null;
  }).filter((x): x is EnlacePipo & { donde: number } => !!x);
  return encontrados
    .sort((a, b) => a.donde - b.donde)
    .slice(0, maximo)
    .map(({ id, texto: t, ruta }) => ({ id, texto: t, ruta }));
}
