// Datos del negocio (a qué se dedica, ciudad, horarios de atención) y el
// primer ingreso guiado. El agente se presenta con esto y ofrece reuniones o
// visitas en estos horarios; la plantilla Turnos da turnos dentro de ellos.
import { requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';
import { perfilDe } from '../services/plantillas.js';
import { normalizarHorarios } from '../services/turnos.js';
import { guardarConfig } from '../services/config-empresa.js';
import { contactoDelNegocio, REDES, usuarioDeRed, webConProtocolo } from '../services/datos-negocio.js';
import { MONEDAS, monedaDeLaEmpresa, POR_PAIS } from '../lib/monedas.js';
import { esPais, olvidarEmpresa, PAISES, paisDe, zonaDe } from '../lib/pais.js';

async function empresa(ws) {
  const { data } = await supabase.from('workspaces').select('id, config, plantillas').eq('id', ws).maybeSingle();
  return data;
}

function datos(w) {
  const n = w?.config?.negocio ?? {};
  return {
    descripcion: n.descripcion ?? '',
    ciudad: n.ciudad ?? '',
    horarios: normalizarHorarios(n.horarios) ?? normalizarHorarios(w?.config?.turnos?.horarios),
    primer_ingreso: w?.config?.primer_ingreso ?? null,
    plantillas: perfilDe(w).plantillas,
    // L3: el rubro que eligió en el alta (estética, salud, gimnasio…), para los ejemplos del primer ingreso
    rubro: w?.config?.registro?.respuestas?.rubro ?? null,
    // CV-162: la moneda de la empresa
    moneda: monedaDeLaEmpresa(w),
    // 14/10: el país (de ahí la hora, los feriados, el código de teléfono y vos o tú) y su zona horaria
    pais: paisDe(w),
    zona_horaria: zonaDe(w),
    paises: Object.entries(PAISES).map(([id, p]) => ({ id, nombre: p.nombre, zonas: p.zonas, moneda: MONEDAS.includes(POR_PAIS[id]) ? POR_PAIS[id] : null })),
    // CV-161: dirección (y si Pipo la puede pasar), web y redes
    ...(() => {
      const c = contactoDelNegocio(w);
      return { direccion: c.direccion ?? '', dar_direccion: c.dar_direccion, web: c.web ?? '', redes: Object.fromEntries(REDES.map((r) => [r, c.redes[r] ?? ''])) };
    })(),
  };
}

export const handleVerNegocio = async (_req, res, _params, _url, user) => {
  const w = await empresa(wsId(user));
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  json(res, 200, { ok: true, negocio: datos(w) });
};

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const esquema = z
  .object({
    descripcion: z.string().trim().max(300).optional(),
    ciudad: z.string().trim().max(80).optional(),
    horarios: z.record(z.string().regex(/^[0-6]$/), z.array(z.tuple([hora, hora])).max(6)).optional(),
    primer_ingreso: z.enum(['hecho']).optional(),
    direccion: z.string().trim().max(200).optional(),
    dar_direccion: z.boolean().optional(),
    moneda: z.enum(MONEDAS).optional(),
    pais: z.string().refine(esPais, { message: 'País desconocido' }).optional(),
    zona_horaria: z.string().max(60).optional(),
    web: z.string().trim().max(200).optional(),
    redes: z.object(Object.fromEntries(REDES.map((r) => [r, z.string().trim().max(200).optional()]))).strict().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['descripcion'] });

export const handleGuardarNegocio = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, esquema, await readBody(req));
  if (!d) return;
  const w = await empresa(wsId(user));
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const config = { ...(w.config ?? {}) };
  const negocio = { ...(config.negocio ?? {}) };
  if (d.descripcion !== undefined) negocio.descripcion = d.descripcion;
  if (d.ciudad !== undefined) negocio.ciudad = d.ciudad;
  if (d.direccion !== undefined) negocio.direccion = d.direccion;
  if (d.dar_direccion !== undefined) negocio.dar_direccion = d.dar_direccion;
  if (d.moneda !== undefined) negocio.moneda = d.moneda;
  // 14/10: el país y su zona (una zona que no es de ese país, la principal del país)
  if (d.pais !== undefined) {
    const antes = paisDe(w);
    negocio.pais = d.pais;
    // Los feriados siguen al país, salvo que haya elegido "Sin feriados automáticos"
    if (config.turnos && config.turnos.pais !== 'ninguno' && (!config.turnos.pais || config.turnos.pais === antes)) config.turnos = { ...config.turnos, pais: d.pais };
  }
  if (d.zona_horaria !== undefined || d.pais !== undefined) {
    const pais = negocio.pais ?? paisDe(w);
    negocio.zona_horaria = PAISES[pais].zonas.includes(d.zona_horaria) ? d.zona_horaria : PAISES[pais].zonas[0];
  }
  if (d.web !== undefined) {
    const web = webConProtocolo(d.web);
    if (web) {
      try {
        new URL(web);
      } catch {
        return json(res, 400, { ok: false, error: 'Revisá la web: tiene que ser una dirección como tunegocio.com.ar.' });
      }
    }
    negocio.web = web ?? '';
  }
  if (d.redes) negocio.redes = { ...(negocio.redes ?? {}), ...Object.fromEntries(Object.entries(d.redes).map(([r, v]) => [r, usuarioDeRed(r, v)])) };
  if (d.horarios !== undefined) {
    const limpios = normalizarHorarios(d.horarios);
    if (!limpios) return json(res, 400, { ok: false, error: 'Poné al menos un día con horario (la hora de inicio antes que la de fin).' });
    negocio.horarios = limpios;
    // Los turnos se dan en los mismos horarios
    if (perfilDe(w).turnos) config.turnos = { ...(config.turnos ?? {}), horarios: limpios };
  }
  config.negocio = negocio;
  if (d.primer_ingreso) config.primer_ingreso = d.primer_ingreso;
  const { data: guardada, error } = await guardarConfig(w.id, w.config, config);
  if (error) return supaErr(res, error);
  if (d.pais !== undefined || d.zona_horaria !== undefined) olvidarEmpresa(w.id);
  json(res, 200, { ok: true, negocio: datos({ ...w, config: guardada }) });
};

export const rutas = [
  ['GET', '/api/negocio', handleVerNegocio],
  ['PUT', '/api/negocio', handleGuardarNegocio],
];
