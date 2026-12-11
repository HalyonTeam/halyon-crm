// Charlas de prueba (empresas demo): escribir como el cliente y abrir una
// charla nueva con un cliente inventado. Solo en cuentas de prueba y solo el
// Super Admin o el modo soporte (services/charla-prueba.js).
import { wsId } from '../auth.js';
import { json, readBody } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { clienteInventado, cuentaDePruebaDeCharla, cuentasDePrueba, entrarComoCliente, puedeProbar } from '../services/charla-prueba.js';

const SOLO_HALYON = { ok: false, code: 'solo_prueba', error: 'Escribir como el cliente es solo para probar: como soporte o en una empresa demo.' };
const NO_ES_DE_PRUEBA = { ok: false, code: 'no_es_de_prueba', error: 'Solo se puede escribir como el cliente en una cuenta de prueba.' };

/** GET /api/conversaciones/prueba/cuentas — las cuentas de prueba (vacío si no es Halyon). */
export const handleCuentasDePrueba = async (_req, res, _params, _url, user) => {
  if (!puedeProbar(user)) return json(res, 200, { ok: true, cuentas: [] });
  const cuentas = await cuentasDePrueba(wsId(user));
  json(res, 200, { ok: true, cuentas: cuentas.map((c) => ({ id: c.id, canal: c.canal, nombre: c.nombre })) });
};

const esquemaTexto = z.object({ texto: z.string().trim().min(1).max(4096) });

/** POST /api/conversaciones/:id/como-cliente { texto } — entra como mensaje del cliente. */
export const handleComoCliente = async (req, res, { id }, _url, user) => {
  if (!puedeProbar(user)) return json(res, 403, SOLO_HALYON);
  const d = validar(res, esquemaTexto, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const deCharla = await cuentaDePruebaDeCharla(ws, id);
  if (!deCharla) return json(res, 403, NO_ES_DE_PRUEBA);
  const { conv, cuenta } = deCharla;
  const mensaje = await entrarComoCliente({ ws, cuenta, contactoRef: conv.contacto_ref, texto: d.texto });
  json(res, 201, { ok: true, mensaje });
};

const esquemaNueva = z.object({
  cuenta_id: uuid,
  nombre: z.string().trim().max(80).optional(),
  texto: z.string().trim().min(1).max(4096),
});

/** POST /api/conversaciones/prueba/nueva { cuenta_id, nombre?, texto } — charla nueva con un cliente inventado. */
export const handleNuevaCharlaDePrueba = async (req, res, _params, _url, user) => {
  if (!puedeProbar(user)) return json(res, 403, SOLO_HALYON);
  const d = validar(res, esquemaNueva, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const cuenta = (await cuentasDePrueba(ws)).find((c) => c.id === d.cuenta_id);
  if (!cuenta) return json(res, 403, NO_ES_DE_PRUEBA);
  const cliente = clienteInventado(cuenta.canal, d.nombre);
  const mensaje = await entrarComoCliente({ ws, cuenta, contactoRef: cliente.ref, perfil: cliente.nombre, texto: d.texto });
  json(res, 201, { ok: true, conversacion_id: mensaje.conversacion_id, mensaje });
};

export const rutas = [
  ['GET', '/api/conversaciones/prueba/cuentas', handleCuentasDePrueba],
  ['POST', '/api/conversaciones/prueba/nueva', handleNuevaCharlaDePrueba],
  ['POST', '/api/conversaciones/:id/como-cliente', handleComoCliente],
];
