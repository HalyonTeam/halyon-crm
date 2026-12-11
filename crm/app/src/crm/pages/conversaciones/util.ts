import type { Conversacion, Mensaje, MiembroCorto } from '@/lib/crm-api';
import { canalDeRef } from '@/crm/lib/canales';
import { diaRelativo, hora, telefono } from '@/lib/formato';
import { linkQueSirve } from '@/lib/link-firmado';

const cuandoDe = (m: Pick<Mensaje, 'sent_at' | 'created_at'>) => m.sent_at ?? m.created_at;

/**
 * Menos consultas (0070): la charla abierta pide solo lo que cambió. Esto lo
 * une con lo que ya se ve, sin duplicar ni desordenar:
 *  - lo borrado se saca;
 *  - lo que ya estaba se reemplaza (estado, reacciones, transcripción), con el
 *    mismo link del archivo si sigue sirviendo (el audio que suena no vuelve a cero);
 *  - lo nuevo se suma en su lugar por fecha; un cambio de un mensaje más viejo
 *    que los cargados no se suma (está en "Ver anteriores");
 *  - un envío en curso se saca cuando el servidor ya lo tiene.
 */
export function unirNovedades(previos: Mensaje[], cambios: Mensaje[], borrados: string[] = []): Mensaje[] {
  const sacar = new Set(borrados);
  const porId = new Map(cambios.map((m) => [m.id, m]));
  const reales = previos.filter((m) => !m.id.startsWith('tmp-') && !sacar.has(m.id));
  const enCurso = previos.filter((m) => m.id.startsWith('tmp-'));
  const masViejo = reales.reduce<string | null>((min, m) => (!min || cuandoDe(m) < min ? cuandoDe(m) : min), null);
  const ya = new Set(reales.map((m) => m.id));
  const actualizados = reales.map((m) => {
    const n = porId.get(m.id);
    if (!n) return m;
    const url = linkQueSirve(m.media_url, n.media_url);
    return url === n.media_url ? n : { ...n, media_url: url ?? null };
  });
  const nuevos = cambios.filter((m) => !ya.has(m.id) && !sacar.has(m.id) && (!masViejo || cuandoDe(m) >= masViejo));
  // Mismo criterio que al cargar la charla: un envío en curso se descarta si el servidor ya lo tiene
  const yaEsta = (t: Mensaje) =>
    nuevos.some(
      (n) =>
        n.direction === 'outbound' &&
        n.type === t.type &&
        (n.body ?? '') === (t.body ?? '') &&
        new Date(cuandoDe(n)).getTime() >= new Date(cuandoDe(t)).getTime() - 5000,
    );
  const juntos = nuevos.length ? [...actualizados, ...nuevos].sort((a, b) => (cuandoDe(a) < cuandoDe(b) ? -1 : cuandoDe(a) > cuandoDe(b) ? 1 : 0)) : actualizados;
  return [...juntos, ...enCurso.filter((m) => m.status === 'failed' || !yaEsta(m))];
}

/** Nombre para mostrar: contacto, o el teléfono con formato. */
export function nombreCharla(
  // A5: lo usan Chats y Hoy (cada uno trae un contacto con más o menos datos)
  c: Pick<Conversacion, 'contacto_ref' | 'canal' | 'nombre_sugerido'> & { contact?: { name?: string | null } | null },
): string {
  const n = c.contact?.name?.trim();
  if (n && n !== c.contacto_ref) return n;
  if (c.nombre_sugerido?.trim()) return c.nombre_sugerido.trim();
  if (c.canal === 'whatsapp') return telefono(c.contacto_ref);
  // Instagram, Facebook (y las redes del catálogo) guardan un id (ig:…, fb:…) que no le dice nada a nadie
  const red = canalDeRef(c.contacto_ref);
  if (red) return red.alguien;
  return c.contacto_ref;
}

const TIPO_TEXTO: Record<string, string> = {
  image: 'Foto',
  video: 'Video',
  audio: 'Audio',
  document: 'Archivo',
  sticker: 'Sticker',
  location: 'Ubicación',
  contacts: 'Contacto',
  template: 'Plantilla',
};

/** Un mensaje en una línea: "Foto: pie", "Archivo: presupuesto.pdf", "Audio"… */
export function textoMensaje(
  tipo: string | null | undefined,
  cuerpo: string | null | undefined,
  archivo?: string | null,
): string {
  const t = tipo ?? 'text';
  const texto = cuerpo?.trim() || archivo?.trim();
  if (t === 'text' || t === 'email' || t === 'interactive' || t === 'button')
    return texto || 'Mensaje';
  const base = TIPO_TEXTO[t] ?? 'Mensaje';
  if (t === 'template') return texto?.replace(/^Plantilla: /, '') || base;
  return texto ? `${base}: ${texto}` : base;
}

/** Vista previa del último mensaje en la lista. */
export function vistaPrevia(c: Conversacion): string {
  return textoMensaje(c.ultimo_mensaje_tipo, c.ultimo_mensaje_texto);
}

/** Hora en la lista: "10:32" hoy, "ayer", "jue", "25 sept". */
export function horaLista(v: string | null): string {
  if (!v) return '';
  return diaRelativo(v) === 'hoy' ? hora(v) : diaRelativo(v);
}

export function sinLeer(c: Conversacion): boolean {
  return c.no_leidos > 0 || c.marcada_no_leida;
}

/** Un elemento del hilo: mensaje, nota interna o separador de día. */
export type Elemento =
  | { tipo: 'dia'; clave: string; texto: string }
  | { tipo: 'mensaje'; clave: string; mensaje: Mensaje; agrupado: boolean }
  | {
      tipo: 'nota';
      clave: string;
      nota: {
        id: string;
        texto: string;
        autor_nombre: string | null;
        created_at: string;
      };
    };

/** Arma el hilo con separadores de día y notas intercaladas por fecha. */
export function armarHilo(
  mensajes: Mensaje[],
  notas: {
    id: string;
    texto: string;
    autor_nombre: string | null;
    created_at: string;
  }[],
): Elemento[] {
  type Item = { t: number; e: Elemento };
  const items: Item[] = [
    ...mensajes.map((m) => ({
      t: new Date(cuandoDe(m)).getTime(),
      e: {
        tipo: 'mensaje',
        clave: m.id,
        mensaje: m,
        agrupado: false,
      } as Elemento,
    })),
    ...notas.map((n) => ({
      t: new Date(n.created_at).getTime(),
      e: { tipo: 'nota', clave: `n-${n.id}`, nota: n } as Elemento,
    })),
  ].sort((a, b) => a.t - b.t);

  const salida: Elemento[] = [];
  let diaAnterior = '';
  let anterior: Mensaje | null = null;
  for (const { t, e } of items) {
    const dia = new Date(t).toDateString();
    if (dia !== diaAnterior) {
      const d = diaRelativo(new Date(t));
      salida.push({
        tipo: 'dia',
        clave: `d-${dia}`,
        texto: d.charAt(0).toUpperCase() + d.slice(1),
      });
      diaAnterior = dia;
      anterior = null;
    }
    if (e.tipo === 'mensaje') {
      const m = e.mensaje;
      const mismoAutor =
        anterior &&
        anterior.direction === m.direction &&
        (anterior.sent_by ?? '') === (m.sent_by ?? '');
      const cerca =
        anterior && t - new Date(cuandoDe(anterior)).getTime() < 5 * 60 * 1000;
      salida.push({ ...e, agrupado: !!(mismoAutor && cerca) });
      anterior = m;
    } else {
      salida.push(e);
      anterior = null;
    }
  }
  return salida;
}

/** "3,2 MB" */
export function tamano(bytes: number | null | undefined): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** "23 h" / "45 min" que le quedan a la ventana de 24 h. */
export function tiempoRestante(hasta: string | null): string {
  if (!hasta) return '';
  const ms = new Date(hasta).getTime() - Date.now();
  if (ms <= 0) return '';
  const min = Math.floor(ms / 60000);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h`;
}

/** Tipos que se pueden adjuntar (lo mismo que acepta WhatsApp). */
export const ACEPTA_ARCHIVOS = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/amr',
  'video/mp4',
  'video/3gpp',
  'application/pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
].join(',');

/** El tipo MIME real (algunos navegadores lo dejan vacío para .docx, etc.). */
export function mimeDe(f: File): string {
  if (f.type) return f.type;
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  const porExt: Record<string, string> = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain',
    csv: 'text/csv',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    mp4: 'video/mp4',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
  };
  return porExt[ext] ?? 'application/octet-stream';
}

/**
 * Lo que propone Pipo en el editor (CH-4) nunca pisa lo que la persona
 * escribió: al tocar "Usar", una respuesta propuesta se suma debajo de lo que
 * ya había (o queda sola si estaba vacío). "Mejorar" sí reemplaza, porque es
 * el mismo texto mejorado y la persona lo eligió.
 */
export function usarPropuesta(actual: string, propuesta: string, tipo: 'respuesta' | 'mejora' | 'resumen'): string {
  const p = propuesta.trim();
  if (tipo === 'mejora') return p;
  const a = actual.trim();
  return a ? `${a}\n\n${p}` : p;
}

// ─── Asignar a… (C3) ─────────────────────────────────────────────────────────

export interface OpcionAsignar {
  /** Id del miembro; null = sin asignar. */
  id: string | null;
  nombre: string;
  actual: boolean;
}

export function opcionesAsignar(equipo: MiembroCorto[], yo: string | null | undefined, actual: string | null | undefined): OpcionAsignar[] {
  const otros = equipo
    .filter((m) => m.id !== yo)
    .map((m) => ({ id: m.id, nombre: m.name || m.email, actual: actual === m.id }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return [...(yo ? [{ id: yo, nombre: 'A mí', actual: actual === yo }] : []), ...otros, { id: null, nombre: 'Sin asignar', actual: !actual }];
}

/** Nombre de quien tiene la charla, para mostrarlo en el botón. */
export function asignadaA(equipo: MiembroCorto[], yo: string | null | undefined, actual: string | null | undefined): string | null {
  if (!actual) return null;
  if (actual === yo) return 'vos';
  const m = equipo.find((x) => x.id === actual);
  return m ? m.name || m.email : 'otra persona';
}

// ─── Borradores por charla ───────────────────────────────────────────────────

/**
 * Qué se está escribiendo: una respuesta al cliente, una nota para el equipo
 * o, solo en las cuentas de prueba y para Halyon, un mensaje como si fuera el
 * cliente (entra como mensaje entrante).
 */
export type ModoRedactor = 'responder' | 'nota' | 'cliente';

/**
 * El modo que vale en el redactor. Con la ventana de 24 h cerrada solo hay
 * notas, salvo escribir como el cliente (en una charla de prueba, que es
 * justamente lo que vuelve a abrir la ventana). Sin permiso para escribir
 * como el cliente, ese modo no existe: vuelve a Responder.
 */
export function modoEfectivo(modo: ModoRedactor, { soloNota = false, comoCliente = false }: { soloNota?: boolean; comoCliente?: boolean } = {}): ModoRedactor {
  if (modo === 'cliente') return comoCliente ? 'cliente' : soloNota ? 'nota' : 'responder';
  return soloNota ? 'nota' : modo;
}

/**
 * Lo escrito en una charla sin mandar, CON su modo (AU-06): una nota interna
 * que quedó a medias vuelve como nota, nunca como respuesta al cliente.
 */
export interface Borrador {
  texto: string;
  modo: ModoRedactor;
}

export const BORRADOR_VACIO: Borrador = { texto: '', modo: 'responder' };

/** Lo escrito en cada charla sin mandar (queda al cambiar de charla). */
export const borradores = new Map<string, Borrador>();

/** El borrador de una charla (vacío y en "Responder" si no había nada). */
export function leerBorrador(convId: string): Borrador {
  return borradores.get(convId) ?? BORRADOR_VACIO;
}

/** Guarda texto y modo juntos. Un borrador vacío en "Responder" no se guarda. */
export function guardarBorrador(convId: string, b: Borrador) {
  if (!b.texto && b.modo === 'responder') borradores.delete(convId);
  else borradores.set(convId, { texto: b.texto, modo: b.modo });
}

// ─── Modo del cuadro en las charlas de prueba (CV-20) ──────────────────────

/**
 * 04/10 (Maxi, para entregar): las charlas de prueba y "escribir como el cliente"
 * quedan solo en desarrollo; en vivo no se ven.
 */
export const CHARLAS_DE_PRUEBA = import.meta.env.DEV;

const CLAVE_MODOS_PRUEBA = 'halyon:modo-charla-prueba';

function leerModosPrueba(): Record<string, ModoRedactor> {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE_MODOS_PRUEBA) ?? '{}');
    return x && typeof x === 'object' ? x : {};
  } catch {
    return {};
  }
}

/**
 * En una charla de prueba (para quien puede escribir como el cliente) el
 * cuadro arranca en "Como el cliente": responder como el negocio calla al agente
 * 30 minutos, y eso confundía al probar. Si se eligió otro modo en esa
 * charla, se recuerda (también al recargar).
 */
export function modoDeCharlaDePrueba(convId: string): ModoRedactor {
  const m = leerModosPrueba()[convId];
  return m === 'responder' || m === 'nota' || m === 'cliente' ? m : 'cliente';
}

/** Recuerda el modo que se eligió a mano en una charla de prueba. */
export function recordarModoDePrueba(convId: string, modo: ModoRedactor) {
  try {
    const todos = leerModosPrueba();
    delete todos[convId];
    todos[convId] = modo;
    // Solo las últimas 50 charlas: no crece para siempre
    const claves = Object.keys(todos);
    for (const k of claves.slice(0, Math.max(0, claves.length - 50))) delete todos[k];
    localStorage.setItem(CLAVE_MODOS_PRUEBA, JSON.stringify(todos));
  } catch {
    /* sin localStorage: vale solo mientras la charla está abierta */
  }
}

/**
 * Deja un texto listo para mandar en una charla (ej. la ubicación de una
 * propiedad o el link de un producto). Si ahí había una nota a medias, no la
 * pisa ni la convierte en mensaje: el texto se suma a lo escrito y queda en
 * "Responder" solo si no había nada escrito como nota.
 */
export function prepararBorrador(convId: string, texto: string) {
  const antes = leerBorrador(convId);
  if (antes.modo === 'nota' && antes.texto.trim()) {
    // Una nota a medias se guarda tal cual: lo nuevo se ve al volver, pero como nota (nunca sale solo)
    guardarBorrador(convId, { texto: `${antes.texto.trim()}\n\n${texto}`, modo: 'nota' });
    return;
  }
  guardarBorrador(convId, { texto, modo: 'responder' });
}

/**
 * Qué modo queda al usar una propuesta de Pipo (AU-06). Un resumen siempre va
 * como nota. Una respuesta pasa a "Responder" solo si no había nada escrito
 * como nota: si lo había, el modo no cambia solo (la nota no puede terminar
 * mandada al cliente por tocar "Usar").
 */
export function modoAlUsarPropuesta(modo: ModoRedactor, textoActual: string, tipo: 'respuesta' | 'mejora' | 'resumen'): ModoRedactor {
  if (tipo === 'resumen') return 'nota';
  if (modo === 'nota' && textoActual.trim()) return 'nota';
  // Lo que propone Pipo es la respuesta del negocio: nunca queda como mensaje "del cliente"
  if (modo === 'cliente' && tipo === 'respuesta') return 'responder';
  return tipo === 'respuesta' ? 'responder' : modo;
}

/**
 * ¿Hay que preguntar antes de pasar de Nota a Responder? Sí, si hay algo
 * escrito: eso se había escrito para el equipo y podría terminar mandado.
 */
export function avisarAlPasarAResponder(modo: ModoRedactor, texto: string): boolean {
  return modo === 'nota' && !!texto.trim();
}
