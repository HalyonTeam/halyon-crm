// Primeros pasos de una empresa nueva (como el "Getting started" de HubSpot o
// Pipedrive): lo que le falta configurar para sacarle el jugo al CRM, según su
// rubro. Se muestra en Hoy a dueños y administradores durante los primeros
// 45 días, hasta que esté todo hecho.
import { supabase } from '../db.js';
import { perfilDe } from './plantillas.js';

const DIAS_VISIBLE = 45;

const cuantos = (tabla, ws, extra = (q) => q) =>
  extra(supabase.from(tabla).select('id', { count: 'exact', head: true }).eq('workspace_id', ws)).then((r) => r.count ?? 0);

export async function primerosPasos(ws) {
  const { data: w } = await supabase.from('workspaces').select('id, created_at, logo_url, config, plantillas, ai_features_enabled').eq('id', ws).maybeSingle();
  if (!w || Date.now() - new Date(w.created_at).getTime() > DIAS_VISIBLE * 86_400_000) return null;
  const perfil = perfilDe(w);
  const t = perfil.textos;
  const sinBorrar = (q) => q.is('deleted_at', null);
  // CV-109: el primer canal (en el onboarding elige cuál: WhatsApp, Instagram o Facebook), o el número heredado
  const canales = await cuantos('cuentas_canal', ws, (q) => q.eq('estado', 'conectada'));
  // CV-109: los horarios ya no se piden en el onboarding: quedan acá
  const conHorarios = Object.values(w.config?.negocio?.horarios ?? w.config?.turnos?.horarios ?? {}).some((f) => Array.isArray(f) && f.length);
  const pasos = [
    { id: 'whatsapp', titulo: 'Conectá tu WhatsApp o Instagram', ayuda: 'Las charlas entran solas y el agente contesta por vos.', link: '/crm/ajustes?seccion=canales', hecho: canales > 0 },
    { id: 'horarios', titulo: 'Poné tus horarios de atención', ayuda: 'El agente ofrece turnos y reuniones solo dentro de ellos.', link: '/crm/ajustes?seccion=empresa', hecho: conHorarios },
    { id: 'logo', titulo: 'Subí tu logo y elegí tu color', ayuda: 'Aparecen en tus links y en tu página.', link: '/crm/ajustes?seccion=empresa', hecho: !!w.logo_url },
  ];
  // CV-49 (paso 4): el agente, prendido y probado (si la empresa tiene la IA)
  if (w.ai_features_enabled) {
    const [{ data: ia }, respondio] = await Promise.all([
      supabase.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle(),
      cuantos('mensajes', ws, (q) => q.eq('sent_by', 'bot')),
    ]);
    const prendido = Object.values(ia?.auto_reply_per_waba ?? {}).some((v) => v === true);
    pasos.push(
      { id: 'probar_agente', titulo: 'Probá el agente', ayuda: 'Escribile como si fueras un cliente, en el Laboratorio de Pipo, y mirá cómo contesta.', link: '/crm/ajustes?seccion=laboratorio', hecho: respondio > 0 || !!w.config?.agente_probado },
      { id: 'agente', titulo: 'Prendé el agente en tu WhatsApp', ayuda: 'Contesta solo, de día y de noche, y te pasa la charla cuando hace falta.', link: '/crm/ajustes?seccion=automatizaciones', hecho: prendido },
    );
  }
  if (perfil.turnos && perfil.tipoNegocio === 'gastronomia') {
    // CV-67: un restaurante carga mesas (no servicios ni quién atiende) y recibe reservas
    const [mesas, reservas] = await Promise.all([
      cuantos('resources', ws, (q) => sinBorrar(q).eq('type', 'mesa').eq('active', true)),
      cuantos('reservations', ws, sinBorrar),
    ]);
    pasos.push(
      { id: 'servicios', titulo: 'Cargá tus mesas', ayuda: 'Con cuántas personas entran en cada una y en qué zona están.', link: '/crm/turnos/configurar?pestana=servicios', hecho: mesas > 0 },
      { id: 'turno', titulo: 'Compartí tu página y recibí la primera reserva', ayuda: 'Pasala por WhatsApp o ponela en tu Instagram.', link: '/crm/turnos', hecho: reservas > 0 },
    );
  } else if (perfil.turnos) {
    const clases = perfil.tipoNegocio === 'clases';
    const [servicios, personas, turnos] = await Promise.all([
      cuantos('services', ws, (q) => sinBorrar(q).eq('active', true)),
      cuantos('staff_members', ws, (q) => sinBorrar(q).eq('active', true)),
      cuantos('appointments', ws, sinBorrar),
    ]);
    pasos.push(
      clases
        ? { id: 'servicios', titulo: 'Cargá tus clases', ayuda: 'Con sus días, sus horarios y cuántos lugares tiene cada una.', link: '/crm/turnos/configurar?pestana=servicios', hecho: servicios > 0 }
        : { id: 'servicios', titulo: 'Cargá tus servicios', ayuda: 'Con duración y precio, para que te saquen turno.', link: '/crm/turnos/configurar', hecho: servicios > 0 },
      // Las clases hoy van sin profe asignado: ese paso es solo de los turnos de a uno
      ...(clases ? [] : [{ id: 'personas', titulo: 'Cargá quiénes atienden', ayuda: 'Cada uno con sus horarios.', link: '/crm/turnos/configurar', hecho: personas > 0 }]),
      clases
        ? { id: 'turno', titulo: 'Compartí tu página y sumá el primer alumno', ayuda: 'Pasala por WhatsApp o ponela en tu Instagram: se anotan solos.', link: '/crm/turnos', hecho: turnos > 0 }
        : { id: 'turno', titulo: 'Compartí tu página y recibí el primer turno', ayuda: 'Pasala por WhatsApp o ponela en tu Instagram.', link: '/crm/turnos', hecho: turnos > 0 },
    );
  }
  if (perfil.ventas) {
    const [contactos, oportunidades, google, propiedades] = await Promise.all([
      cuantos('contacts', ws, sinBorrar),
      cuantos('leads', ws, sinBorrar),
      cuantos('integrations', ws, (q) => q.eq('provider', 'google')),
      perfil.principal === 'inmobiliaria' ? cuantos('projects', ws, sinBorrar) : Promise.resolve(1),
    ]);
    pasos.push(
      { id: 'contactos', titulo: `Cargá o importá tus ${t.contactos.toLowerCase()}`, ayuda: 'Desde una planilla o uno por uno.', link: '/crm/contactos', hecho: contactos > 0 },
      { id: 'oportunidad', titulo: `Cargá tu primera ${t.oportunidad}`, ayuda: 'Y seguila hasta cerrarla, con un próximo paso siempre.', link: '/crm/embudo', hecho: oportunidades > 0 },
    );
    if (perfil.principal === 'inmobiliaria')
      pasos.push({ id: 'propiedad', titulo: 'Cargá tu primera propiedad', ayuda: 'El CRM te dice qué consultas la buscan.', link: '/crm/proyectos', hecho: propiedades > 0 });
    pasos.push({ id: 'google', titulo: 'Conectá Google Calendar', ayuda: `Tus ${t.reuniones.toLowerCase()} quedan en tu calendario.`, link: '/crm/ajustes?seccion=conexiones', hecho: google > 0 });
  }
  const equipo = await cuantos('team_members', ws, sinBorrar);
  pasos.push({ id: 'equipo', titulo: 'Invitá a tu equipo', ayuda: 'Cada uno entra con su cuenta y ve lo suyo.', link: '/crm/ajustes?seccion=equipo', hecho: equipo > 1 });

  const hechos = pasos.filter((p) => p.hecho).length;
  if (hechos === pasos.length) return null;
  return { pasos: ordenSegunElAlta(pasos, w.config?.registro?.respuestas), hechos, total: pasos.length };
}

// CV-68: lo que contestó en el alta ("qué querés resolver primero", cuántos
// son) pone primero lo suyo. Sin respuestas, queda el orden de siempre.
const PRIMERO_SEGUN_OBJETIVO = {
  turnos: ['servicios', 'turno', 'whatsapp'],
  whatsapp: ['whatsapp', 'probar_agente', 'agente'],
  clientes: ['contactos', 'whatsapp'],
  vender: ['oportunidad', 'whatsapp', 'contactos'],
};

/** Ordena los pasos según las respuestas del alta (exportada para las pruebas). */
export function ordenSegunElAlta(pasos, respuestas = {}) {
  const primero = [...(PRIMERO_SEGUN_OBJETIVO[respuestas?.objetivo] ?? [])];
  // Si son varios, sumar al equipo sube; si trabaja solo, queda al final
  if (respuestas?.equipo === 'chico' || respuestas?.equipo === 'grande') primero.push('equipo');
  const lugar = (id) => {
    const i = primero.indexOf(id);
    return i === -1 ? primero.length : i;
  };
  return pasos.map((p, i) => ({ p, i })).sort((a, b) => lugar(a.p.id) - lugar(b.p.id) || a.i - b.i).map((x) => x.p);
}
