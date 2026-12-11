// Etapas del embudo y de proyectos de cada empresa: las de su plantilla
// (services/plantillas.js) o las que la empresa cambió en workspaces.config.
// tipo: 'abierta' | 'ganada' | 'perdida'. diasFrio: cuántos días puede estar
// quieta una oportunidad en esa etapa antes de avisar que se enfría.
import { supabase } from '../db.js';
import { perfilDe } from './plantillas.js';

/** Etapas viejas (datos de antes de la plantilla): se siguen entendiendo. */
const VIEJAS = {
  negociacion: { id: 'negociacion', nombre: 'En negociación', tipo: 'abierta', diasFrio: 5 },
  cliente: { id: 'cliente', nombre: 'Cliente', tipo: 'ganada' },
  perdido: { id: 'perdido', nombre: 'Perdido', tipo: 'perdida' },
};

export function etapasDe(workspace) {
  return perfilDe(workspace).embudo.etapas;
}

export function etapa(workspace, id) {
  return etapasDe(workspace).find((e) => e.id === id) ?? VIEJAS[id] ?? null;
}

export function diasFrio(workspace, id) {
  return Number(etapa(workspace, id)?.diasFrio) || 5;
}

export async function workspaceConEmbudo(workspaceId) {
  const { data } = await supabase.from('workspaces').select('id, name, commercial_name, config, plantillas').eq('id', workspaceId).maybeSingle();
  return data;
}

// ─── Etapas de los proyectos (workspaces.config.proyectos.etapas) ──────────
// tipo: 'activa' | 'terminada'

const PROYECTO_VIEJAS = {
  propuesta: { id: 'propuesta', nombre: 'Propuesta', tipo: 'activa' },
  revision: { id: 'revision', nombre: 'Revisión', tipo: 'activa' },
  entregada: { id: 'entregada', nombre: 'Entregada', tipo: 'terminada' },
  pago_pendiente: { id: 'pago_pendiente', nombre: 'Pago pendiente', tipo: 'activa' },
  cerrada: { id: 'cerrada', nombre: 'Cerrada', tipo: 'terminada' },
};

export function etapasProyectoDe(workspace) {
  return perfilDe(workspace).proyectos.etapas;
}

export function etapaProyecto(workspace, id) {
  return etapasProyectoDe(workspace).find((e) => e.id === id) ?? PROYECTO_VIEJAS[id] ?? (id ? { id, nombre: id, tipo: 'activa' } : null);
}
