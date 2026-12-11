/**
 * Catálogo de canales de la app (FB-G8), gemelo de crm/api/src/canales/catalogo.js:
 * nombre, ícono, color, qué admite cada canal y cómo se conecta. Chats,
 * Comentarios, Canales, la ficha del contacto y el resto de la app sacan de
 * acá lo que muestran. Sumar una red nueva es agregar una entrada acá y en la API.
 */
import { Facebook, Instagram, Mail, MessageCircle, type LucideIcon } from '@/components/iconos';

export interface CanalInfo {
  id: string;
  nombre: string;
  icono: LucideIcon;
  /** Clases del círculo con el ícono (sobre el avatar de la charla). */
  insignia: string;
  /** Mensajes directos en la bandeja Chats. */
  chat: boolean;
  /** Se conecta en Configuración → Canales (el mail va por Conexiones). */
  conectable: boolean;
  comentarios: boolean;
  plantillas: boolean;
  ventana24h: boolean;
  bot: boolean;
  /** Cómo se guarda a la persona en la charla: ig:123, fb:123 (null = teléfono o mail). */
  prefijo: string | null;
  /** Qué se ve cuando no hay nombre ("Alguien en Instagram"). */
  alguien: string;
  /** Para qué sirve, en la tarjeta de Canales. */
  ayuda: string;
  /** Lo que hace falta antes de conectar. */
  requisitos: string[];
}

export const CATALOGO_CANALES: Record<string, CanalInfo> = {
  whatsapp: {
    id: 'whatsapp',
    nombre: 'WhatsApp',
    icono: MessageCircle,
    insignia: 'bg-verde text-white',
    chat: true,
    conectable: true,
    comentarios: false,
    plantillas: true,
    ventana24h: true,
    bot: true,
    prefijo: null,
    alguien: 'Alguien en WhatsApp',
    ayuda: 'Las charlas de tu número entran a Chats y el agente puede responder por vos.',
    requisitos: ['El número de tu negocio', 'Entrar con el Facebook del negocio'],
  },
  instagram: {
    id: 'instagram',
    nombre: 'Instagram',
    icono: Instagram,
    insignia: 'bg-[linear-gradient(45deg,#f58529,#dd2a7b,#8134af)] text-white',
    chat: true,
    conectable: true,
    comentarios: true,
    plantillas: false,
    ventana24h: false,
    bot: true,
    prefijo: 'ig:',
    alguien: 'Alguien en Instagram',
    ayuda: 'Mensajes directos y comentarios de tus publicaciones y anuncios.',
    requisitos: ['Una cuenta profesional (de empresa o de creador)', 'El usuario y la contraseña de esa cuenta'],
  },
  facebook: {
    id: 'facebook',
    nombre: 'Facebook',
    icono: Facebook,
    insignia: 'bg-[#1877f2] text-white',
    chat: true,
    conectable: true,
    comentarios: true,
    plantillas: false,
    ventana24h: false,
    bot: true,
    prefijo: 'fb:',
    alguien: 'Alguien en Facebook',
    ayuda: 'Los mensajes de Messenger y los comentarios de tu página.',
    requisitos: ['Una página de Facebook del negocio', 'Ser administrador de esa página'],
  },
  email: {
    id: 'email',
    nombre: 'Mail',
    icono: Mail,
    insignia: 'bg-sheet text-ink-soft',
    chat: false,
    conectable: false,
    comentarios: false,
    plantillas: false,
    ventana24h: false,
    bot: false,
    prefijo: null,
    alguien: 'Alguien por mail',
    ayuda: 'Tu casilla, con su bandeja aparte en Correo.',
    requisitos: [],
  },
};

const todos = () => Object.values(CATALOGO_CANALES);
export const canalInfo = (id: string | null | undefined): CanalInfo | null => (id ? (CATALOGO_CANALES[id] ?? null) : null);
export const nombreCanal = (id: string | null | undefined) => canalInfo(id)?.nombre ?? String(id ?? '');
export const iconoCanal = (id: string | null | undefined): LucideIcon => canalInfo(id)?.icono ?? MessageCircle;
export const canalesDeChat = () => todos().filter((c) => c.chat);
export const canalesConectables = () => todos().filter((c) => c.conectable);
export const canalesConComentarios = () => todos().filter((c) => c.comentarios);
export const admite = (id: string | null | undefined, que: 'comentarios' | 'plantillas' | 'ventana24h' | 'bot' | 'chat') => !!canalInfo(id)?.[que];

/** ¿Esta referencia es un id de una red (ig:…, fb:…) y no un teléfono o un mail? */
export function canalDeRef(ref: string | null | undefined): CanalInfo | null {
  const r = String(ref ?? '');
  return todos().find((c) => c.prefijo && r.startsWith(c.prefijo)) ?? null;
}

/** Solo pruebas: suma un canal de mentira. Devuelve cómo sacarlo. */
export function _sumarCanal(c: Partial<CanalInfo> & { id: string; nombre: string }) {
  CATALOGO_CANALES[c.id] = {
    icono: MessageCircle,
    insignia: 'bg-sheet text-ink-soft',
    chat: true,
    conectable: true,
    comentarios: false,
    plantillas: false,
    ventana24h: false,
    bot: false,
    prefijo: null,
    alguien: `Alguien en ${c.nombre}`,
    ayuda: '',
    requisitos: [],
    ...c,
  };
  return () => {
    delete CATALOGO_CANALES[c.id];
  };
}
