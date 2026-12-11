import { MARCA } from '@/lib/marca';
/** Soporte de Halyon: por ahora, por mail (pedido de Maxi, P28). Sale de la marca (ON6). */
export const MAIL_AYUDA = MARCA.soporte;

/**
 * El mensaje de "plan lleno", igual que el de la API (`api/src/services/planes.js`,
 * textoPlanLleno). que: 'cuenta' (de un canal) o 'persona'.
 */
export function textoPlanLleno({ maximo, que = 'cuenta', canal = null }: { maximo: number; que?: 'cuenta' | 'persona'; canal?: string | null }): string {
  const n = Number(maximo) || 0;
  const uno = n === 1;
  const cosa = que === 'persona' ? (uno ? 'persona' : 'personas') : `${uno ? 'cuenta' : 'cuentas'}${canal ? ` de ${canal}` : ''}`;
  const estan = que === 'persona' ? (uno ? 'ya está' : 'ya están todas') : uno ? 'ya está conectada' : 'ya están todas';
  return `Tu plan incluye ${n} ${cosa} y ${estan}. Para sumar ${que === 'persona' ? 'más' : 'otra'}, escribinos a ${MAIL_AYUDA}.`;
}

/**
 * Link para pedir ayuda por mail, con la empresa, quién escribe y en qué
 * pantalla estaba, así se responde sin ir y venir.
 */
export function linkAyudaPorMail({ empresa, persona, pantalla }: { empresa?: string | null; persona?: string | null; pantalla?: string | null }) {
  const asunto = `Ayuda con ${MARCA.nombre}${empresa ? ` · ${empresa}` : ''}`;
  const cuerpo = [
    'Hola, necesito ayuda con:',
    '',
    '',
    '—',
    empresa ? `Empresa: ${empresa}` : null,
    persona ? `Quién escribe: ${persona}` : null,
    pantalla ? `Pantalla: ${pantalla}` : null,
  ]
    .filter((x) => x !== null)
    .join('\n');
  return `mailto:${MAIL_AYUDA}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
}

type TipoNegocio = 'servicios' | 'clases' | 'gastronomia';

const SECCIONES: Record<string, string> = {
  cuenta: '/general/empezar/entrar-y-seguridad',
  canales: '/general/empezar/conectar-whatsapp',
  conexiones: '/general/empezar/conexiones',
  equipo: '/general/equipo-y-permisos/equipo-y-roles',
  automatizaciones: '/general/el-bot/prender-el-bot',
  laboratorio: '/general/el-bot/laboratorio-de-pipo',
  pagina: '/rubros/turnos/pagina-publica',
  fidelizacion: '/rubros/turnos/fidelizacion',
};

/**
 * La guía de la pantalla (o el inicio de la ayuda si no hay una para esa pantalla).
 * Vacío si la instalación no publicó su sitio de ayuda (VITE_MARCA_AYUDA): quien llama no muestra el link.
 */
export function guiaDePantalla(pathname: string, search = '', tipo: TipoNegocio = 'servicios', inmobiliaria = false): string {
  const ruta = (() => {
    if (pathname.startsWith('/crm/ajustes')) return SECCIONES[new URLSearchParams(search).get('seccion') ?? ''] ?? '';
    if (pathname.startsWith('/crm/turnos/fidelidad')) return '/rubros/turnos/fidelizacion';
    if (pathname.startsWith('/crm/turnos/configurar')) return tipo === 'clases' ? '/rubros/clases/clases-con-cupo' : tipo === 'gastronomia' ? '/rubros/mesas/reservas-de-mesa' : '/rubros/turnos/configurar';
    if (pathname.startsWith('/crm/turnos')) return tipo === 'clases' ? '/rubros/clases' : tipo === 'gastronomia' ? '/rubros/mesas/reservas-de-mesa' : '/rubros/turnos/dia-a-dia';
    if (pathname.startsWith('/crm/embudo')) return inmobiliaria ? '/rubros/inmobiliarias' : '/rubros/ventas/embudo';
    if (pathname.startsWith('/crm/productos')) return '/rubros/ventas/productos';
    if (pathname.startsWith('/crm/proyectos')) return inmobiliaria ? '/rubros/inmobiliarias/cartera' : '';
    const diario: Record<string, string> = { hoy: 'hoy', chats: 'chats', conversaciones: 'chats', contactos: 'contactos', agenda: 'agenda', tareas: 'tareas' };
    const seccion = pathname.split('/')[2] ?? '';
    return diario[seccion] ? `/general/uso-diario/${diario[seccion]}` : '';
  })();
  return MARCA.ayuda ? `${MARCA.ayuda}${ruta}` : '';
}
