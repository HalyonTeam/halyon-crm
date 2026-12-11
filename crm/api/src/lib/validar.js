import { z } from 'zod';
import { json } from './http.js';

export { z };

/**
 * Valida `datos` con un esquema de zod. Si falla, responde 400 con un mensaje
 * claro y devuelve null (el handler corta con `if (!x) return;`).
 * Si pasa, devuelve los datos limpios: solo los campos que declara el esquema.
 */
export function validar(res, esquema, datos) {
  const r = esquema.safeParse(datos ?? {});
  if (r.success) return r.data;
  const primero = r.error.issues[0];
  const campo = primero?.path?.join('.') || 'datos';
  json(res, 400, {
    ok: false,
    error: `Revisá "${campo}": ${traducir(primero)}`,
    campos: r.error.issues.map((i) => ({ campo: i.path.join('.'), error: traducir(i) })),
  });
  return null;
}

function traducir(issue) {
  if (!issue) return 'dato inválido';
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined ? 'es obligatorio' : 'tiene un formato inválido';
    case 'too_small':
      return issue.origin === 'string' ? (issue.minimum <= 1 ? 'no puede estar vacío' : `mínimo ${issue.minimum} caracteres`) : `mínimo ${issue.minimum}`;
    case 'too_big':
      return issue.origin === 'string' ? `máximo ${issue.maximum} caracteres` : `máximo ${issue.maximum}`;
    case 'invalid_format':
      return issue.format === 'email' ? 'no es un mail válido' : 'tiene un formato inválido';
    case 'invalid_value':
      // Un mensaje propio del esquema (por ejemplo, "tenés que aceptar los términos") se muestra tal cual
      return /^Invalid/.test(issue.message || '') ? 'no es una opción válida' : issue.message;
    default:
      return issue.message || 'dato inválido';
  }
}

// Piezas comunes
// Cualquier identificador con forma de uuid (sin exigir la versión): el de
// Halyon Team es 00000000-0000-0000-0000-000000000001 y la base lo acepta.
export const uuid = z.guid();
export const textoCorto = (max = 200) => z.string().trim().min(1).max(max);
export const textoOpcional = (max = 5000) =>
  z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
export const fecha = z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));

/**
 * Para comparar un texto entero sin mayúsculas con .ilike(): escapa los
 * comodines (% y _) para que un mail como "%@x.com" no coincida con otros.
 */
/**
 * Un nombre que escribe alguien de afuera (formularios públicos): sin links.
 * Ese texto termina en el aviso y en el mail que recibe el equipo; con un link
 * adentro serviría para mandar propaganda o engaños desde la casilla del CRM.
 */
const PARECE_LINK = /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|ar|io|co|xyz|info|app|me|ly|top|click|link|site|online)\b)/i;
export const nombreDeAfuera = (min = 2, max = 120) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((v) => !PARECE_LINK.test(v), { message: 'Escribí solo el nombre, sin links' });

export const sinComodines = (texto) => String(texto ?? '').replace(/[\\%_]/g, (c) => `\\${c}`);
