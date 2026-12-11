// Los mismos nombres que en Equipo y permisos (Bloque 17)
const ROL_NOMBRE = { owner: 'dueño', admin: 'administración', vendedor: 'ventas', operador: 'operación', viewer: 'solo lectura' };
import { limitesDe, lugarParaOtroQueAtiende, textoPlanLleno } from '../services/planes.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { getAuth } from 'firebase-admin/auth';
import { invalidateWsCache, olvidarRevocacion, requireRole, requireSuperAdmin, wsId } from '../auth.js';
import { auditar } from '../services/auditoria.js';
import { dentroDelLimite } from '../lib/limite.js';
import { validar, z } from '../lib/validar.js';
import { olvidarPermisos, olvidarVisibilidad, PERMISOS, permisosDe, ROLES_CON_PERMISOS, vendedorVe } from '../services/permisos.js';
import { personasDelPlan } from './workspace.js';
import { ordenarRoles, rolesDe, rolPrincipal } from '../services/roles.js';
import { perfilDe } from '../services/plantillas.js';
import { OCUPAN } from '../services/turnos.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { guardarConfig } from '../services/config-empresa.js';
import { linkParaContrasena } from './entrar.js';
import { conDosPasos, olvidarRequeridos } from '../services/dos-pasos.js';


// ─── Team / Invitaciones ─────────────────────────────────────────────────────

export const VALID_ROLES = ['owner', 'admin', 'vendedor', 'operador', 'viewer'];

/** Un rol propio de la empresa (o null si no existe). */
async function rolPropio(ws, id) {
  const { data } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  return (data?.config?.equipo?.roles_personalizados ?? []).find((r) => r.id === id) ?? null;
}


/** Nombres del equipo activo (para asignar charlas y tareas). Lo ve cualquier integrante. */
export const handleEquipoCorto = async (_req, res, _params, _url, user) => {
  const { data, error } = await supabase
    .from('team_members')
    .select('id, name, email, role')
    .eq('workspace_id', wsId(user))
    .eq('status', 'activo')
    .is('deleted_at', null)
    .order('name');
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, equipo: data ?? [] });
};

/** PATCH /api/yo — cada persona cambia sus datos: nombre y teléfono (FB-G1). */
export const handleActualizarYo = async (req, res, _params, _url, user) => {
  const d = validar(
    res,
    z
      .object({
        name: z.string().trim().min(1, 'Poné tu nombre').max(80).optional(),
        telefono: z.string().trim().max(40).regex(/^[+\d\s()-]*$/, 'Solo números, espacios y +').nullish(),
      })
      .refine((x) => x.name !== undefined || x.telefono !== undefined, { message: 'Nada para cambiar', path: ['name'] }),
    await readBody(req),
  );
  if (!d) return;
  if (!user.memberId) return json(res, 404, { ok: false, error: 'No encontramos tu usuario' });
  const cambio = {};
  if (d.name !== undefined) cambio.name = d.name;
  if (d.telefono !== undefined) cambio.telefono = d.telefono || null;
  const { data, error } = await supabase
    .from('team_members')
    .update(cambio)
    .eq('id', user.memberId)
    .eq('workspace_id', wsId(user))
    .select('id, name, email, role, telefono')
    .maybeSingle();
  if (error) return supaErr(res, error);
  invalidateWsCache(user.uid);
  json(res, 200, { ok: true, me: data });
};

/**
 * PUT /api/yo/foto { foto } (CV-42): la foto de perfil de la persona, aunque
 * no entre con Google. Una imagen chica (la app la achica antes); null la saca.
 * También queda en su ficha de "quién atiende", si atiende turnos.
 */
export const handleFotoYo = async (req, res, _params, _url, user) => {
  const d = validar(res, z.object({ foto: z.string().max(200_000).nullable() }), await readBody(req));
  if (!d) return;
  if (!user.memberId) return json(res, 404, { ok: false, error: 'No encontramos tu usuario' });
  const foto = d.foto?.trim() || null;
  if (foto && !/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(foto)) return json(res, 400, { ok: false, error: 'La foto tiene que ser una imagen PNG, JPG o WebP.' });
  const { error } = await supabase.from('team_members').update({ avatar_url: foto }).eq('id', user.memberId).eq('workspace_id', wsId(user));
  if (error?.code === '42703') return json(res, 503, { ok: false, error: 'Todavía no se pueden guardar fotos. Probá más tarde.' });
  if (error) return supaErr(res, error);
  await supabase.from('staff_members').update({ avatar_url: foto }).eq('workspace_id', wsId(user)).eq('team_member_id', user.memberId);
  invalidateWsCache(user.uid);
  json(res, 200, { ok: true, foto });
};

/** Las fotos del equipo (CV-42), o {} si la columna todavía no está (migración 0053). */
export async function fotosDelEquipo(ws) {
  const { data, error } = await supabase.from('team_members').select('id, avatar_url').eq('workspace_id', ws).not('avatar_url', 'is', null);
  if (error) return {};
  return Object.fromEntries((data ?? []).map((m) => [m.id, m.avatar_url]));
}

export const handleListTeam = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data, error } = await supabase
    .from('team_members')
    .select('id, email, name, role, roles, rol_personalizado, status, invited_by, invited_at, accepted_at, last_active_at')
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .order('invited_at', { ascending: false });
  if (error) return supaErr(res, error);
  // Quién tiene prendida la verificación en dos pasos (login nuevo): solo lo ven dueños y administradores
  const conDos = await conDosPasos((data ?? []).map((m) => m.email)).catch(() => new Set());
  const [fotos, atienden] = await Promise.all([fotosDelEquipo(wsId(user)), atiendenDe(wsId(user))]);
  const { data: w } = await supabase.from('workspaces').select('exigir:config->seguridad->exigir_dos_pasos').eq('id', wsId(user)).maybeSingle();
  json(res, 200, {
    ok: true,
    members: (data ?? []).map((m) => ({ ...m, avatar_url: fotos[m.id] ?? null, atiende: atienden.porMiembro.has(m.id), dos_pasos: conDos.has(String(m.email ?? '').toLowerCase()) })),
    // CV-03: quienes atienden sin usar el CRM (se los puede invitar)
    atienden_sin_cuenta: atienden.sinCuenta,
    seguridad: { exigir_dos_pasos: w?.exigir === true },
  });
};

/**
 * PUT /api/team/seguridad { exigir_dos_pasos } — el dueño le pide a todo el
 * equipo la verificación en dos pasos (apagado por defecto). Quien no la
 * tenga prendida igual recibe el código al entrar desde un dispositivo nuevo.
 */
export const handleSeguridadEquipo = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner'])) return;
  const d = validar(res, z.object({ exigir_dos_pasos: z.boolean() }), await readBody(req));
  if (!d) return;
  const { data: w, error } = await supabase.from('workspaces').select('config').eq('id', wsId(user)).maybeSingle();
  if (error) return supaErr(res, error);
  const antes = w?.config ?? {};
  const { error: e2 } = await guardarConfig(wsId(user), antes, { ...antes, seguridad: { ...(antes.seguridad ?? {}), exigir_dos_pasos: d.exigir_dos_pasos } });
  if (e2) return supaErr(res, e2);
  olvidarRequeridos();
  json(res, 200, { ok: true, seguridad: { exigir_dos_pasos: d.exigir_dos_pasos } });
};


export const handleInviteTeam = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  // Cada invitación puede mandar un mail: con límite
  if (!dentroDelLimite(`invitar:${user.uid}`, 30, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Invitaste a muchas personas seguidas. Probá en un rato.' });
  const body = validar(
    res,
    z.object({
      email: z.string().trim().toLowerCase().email().max(200),
      name: z.string().trim().max(120).nullish(),
      role: z.enum(VALID_ROLES).optional(),
      // Más de un rol (P24): le valen los permisos del más alto
      roles: z.array(z.enum(VALID_ROLES)).min(1).max(4).optional(),
      staff_for: z.array(z.enum(['appointments', 'reservations'])).max(2).optional(),
      staff_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
      // Un rol propio de la empresa (FB-G4): la persona toma su base
      rol_personalizado: z.string().max(40).nullish(),
      // CV-40: "Atiende clientes" (aparece en la página para sacar turno), aparte del perfil
      atiende: z.boolean().optional(),
      // CV-03: alguien que ya atendía sin usar el CRM: se le suma la cuenta
      persona_id: z.string().uuid().nullish(),
    }),
    await readBody(req),
  );
  if (!body) return;
  const email = body.email;
  const name = body.name || null;
  const propio = body.rol_personalizado ? await rolPropio(wsId(user), body.rol_personalizado) : null;
  if (body.rol_personalizado && !propio) return json(res, 400, { ok: false, error: 'Ese rol no existe' });
  const roles = propio ? [propio.base] : ordenarRoles(body.roles ?? [body.role ?? 'viewer']);
  const role = rolPrincipal(roles);
  if (roles.includes('owner') && user.role !== 'owner') {
    return json(res, 403, { ok: false, error: 'Solo un dueño puede invitar a otro dueño' });
  }

  // Sprint 8 — Equipo unificado: aceptar staff_for=['appointments','reservations']
  // y crear staff_members vinculados automáticamente.
  const staffFor = Array.isArray(body.staff_for) ? body.staff_for : [];
  // En Turnos, "Profesional" (operador) atiende: va a la agenda
  const { data: wsTurnos } = await supabase.from('workspaces').select('name, commercial_name, plantillas, config').eq('id', wsId(user)).maybeSingle();
  const daTurnos = perfilDe(wsTurnos ?? {}).turnos;
  const isStaffAppointments = daTurnos && (body.atiende ?? (staffFor.includes('appointments') || (roles.includes('operador') && perfilDe(wsTurnos ?? {}).principal === 'turnos')));
  const isStaffReservations = staffFor.includes('reservations');
  const staffColor = body.staff_color || null;

  // El plan puede tener un máximo de personas (P10)
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', wsId(user)).maybeSingle();
  const maximo = limitesDe(w?.config).usuarios;
  if (typeof maximo === 'number' && (await personasDelPlan(wsId(user))) >= maximo) {
    return json(res, 402, { ok: false, code: 'plan_sin_lugar', error: textoPlanLleno({ maximo, que: 'persona' }) });
  }

  // Si la persona ya está en el equipo, invitar no le cambia el rol (así un
  // administrador no puede degradar al dueño reinvitándolo). Se restaura solo
  // a quien se había sacado.
  const { data: yaEsta } = await supabase
    .from('team_members')
    .select('id, role, status')
    .eq('workspace_id', wsId(user))
    .eq('email', email)
    .is('deleted_at', null)
    .maybeSingle();
  if (yaEsta) {
    return json(res, 409, {
      ok: false,
      code: 'ya_en_el_equipo',
      error: `Esa persona ya está en el equipo (${ROL_NOMBRE[yaEsta.role] ?? yaEsta.role}). Si querés cambiarle el rol, hacelo desde la lista.`,
    });
  }

  // Upsert por (workspace, email): si se había sacado, vuelve pendiente
  const { data, error } = await supabase
    .from('team_members')
    .upsert(
      {
        workspace_id: wsId(user),
        email,
        ...(name ? { name } : {}),
        role,
        roles,
        rol_personalizado: propio?.id ?? null,
        status:       'pendiente',
        invited_by:   user?.email || user?.uid || null,
        invited_at:   new Date().toISOString(),
        deleted_at:   null,
      },
      { onConflict: 'workspace_id,email' },
    )
    .select()
    .single();
  if (error) return supaErr(res, error);

  // Si pidieron staff de turnos: upsert staff_members con team_member_id
  if (isStaffAppointments) {
    try {
      // Buscar staff existente con este team_member_id (case: re-invite)
      const { data: existing } = await supabase
        .from('staff_members')
        .select('id')
        .eq('workspace_id', wsId(user))
        .eq('team_member_id', data.id)
        .is('deleted_at', null)
        .maybeSingle();

      // CV-03: si ya atendía sin cuenta, se le suma la cuenta a esa misma persona (con sus turnos y horarios)
      const { data: sinCuenta } = !existing && body.persona_id
        ? await supabase.from('staff_members').select('id').eq('id', body.persona_id).eq('workspace_id', wsId(user)).is('team_member_id', null).is('deleted_at', null).maybeSingle()
        : { data: null };
      if (sinCuenta) {
        await supabase.from('staff_members').update({ team_member_id: data.id, email, active: true }).eq('id', sinCuenta.id);
      } else if (!existing) {
        await supabase.from('staff_members').insert({
          workspace_id:   wsId(user),
          team_member_id: data.id,
          name:           name || email.split('@')[0],
          email,
          color:          staffColor,
          working_hours:  {},
          active:         true,
          display_order:  0,
        });
      }
    } catch (err) {
      console.warn('[team-invite] no se pudo crear staff_members:', err.message);
    }
  }

  // TODO Sprint 11: cuando exista la tabla resources/reservations_staff,
  // crear la fila aquí también si isStaffReservations.

  // Email de invitación (best-effort, no bloquea)
  // El botón entra y pide "Creá tu contraseña" (login nuevo)
  if (mailDelSistemaListo()) {
    linkParaContrasena(email, { invitacion: true })
      .then((link) =>
        mandarPlantilla(
          'invitacion_equipo',
          { motivo: 'equipo', nombre: name ?? null, quien: user?.memberName || null, empresa: wsTurnos?.commercial_name || wsTurnos?.name || 'tu equipo', rol: role, email, link },
          { to: email },
        ),
      )
      .then((r) => !r.ok && console.warn('[team] email invite falló:', r.error))
      .catch((err) => console.warn('[team] email invite falló:', err.message));
  }

  json(res, 201, { ok: true, member: data, staff_for: { appointments: isStaffAppointments, reservations: isStaffReservations } });
};


/**
 * POST /api/team/:id/reenviar (CV-39): si a alguien del equipo se le perdió el
 * mail de invitación, el dueño o un administrador se lo vuelve a mandar. Solo
 * para quien todavía no entró. El link para crear la contraseña va solo por
 * mail (nunca a la pantalla: si no, otro podría crear la cuenta en su nombre).
 */
export const handleReenviarInvitacion = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  if (!dentroDelLimite(`reenviar:${user.uid}`, 10, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Reenviaste muchas invitaciones seguidas. Probá en un rato.' });
  const { data: m } = await supabase.from('team_members').select('id, email, name, role, status').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
  if (!m) return json(res, 404, { ok: false, error: 'No encontrado' });
  if (m.status !== 'pendiente') return json(res, 409, { ok: false, error: 'Esta persona ya entró: no hace falta invitarla de nuevo.' });
  if (!mailDelSistemaListo()) return json(res, 503, { ok: false, error: 'Ahora no se pueden mandar mails. Pasale el link para entrar.' });
  const { data: w } = await supabase.from('workspaces').select('name, commercial_name').eq('id', wsId(user)).maybeSingle();
  try {
    const link = await linkParaContrasena(m.email, { invitacion: true });
    const r = await mandarPlantilla(
      'invitacion_equipo',
      { motivo: 'equipo', nombre: m.name ?? null, quien: user?.memberName || null, empresa: w?.commercial_name || w?.name || 'tu equipo', rol: m.role, email: m.email, link },
      { to: m.email },
    );
    if (!r.ok) return json(res, 502, { ok: false, error: 'No se pudo mandar el mail. Probá de nuevo o pasale el link para entrar.' });
  } catch (err) {
    console.warn('[team] reenviar invitación falló:', err.message);
    return json(res, 502, { ok: false, error: 'No se pudo mandar el mail. Probá de nuevo o pasale el link para entrar.' });
  }
  await supabase.from('team_members').update({ invited_at: new Date().toISOString() }).eq('id', m.id);
  json(res, 200, { ok: true, email: m.email });
};

/**
 * POST /api/team/:id/atiende { atiende, persona_id? } (CV-40, CV-03): "Atiende
 * clientes" va aparte del perfil. Prendido, la persona aparece en "Quiénes
 * atienden" (y en la página para sacar turno); con persona_id se une a alguien
 * que ya atendía sin cuenta. Apagado, deja de aparecer, salvo que tenga turnos
 * por venir (primero hay que pasarlos).
 */
export const handleAtiende = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ atiende: z.boolean(), persona_id: z.string().uuid().nullish() }), await readBody(req));
  if (!d) return;
  const { data: m } = await supabase.from('team_members').select('id, name, email').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
  if (!m) return json(res, 404, { ok: false, error: 'No encontrado' });
  const { data: w } = await supabase.from('workspaces').select('plantillas, config').eq('id', wsId(user)).maybeSingle();
  if (!perfilDe(w ?? {}).turnos) return json(res, 400, { ok: false, error: 'Tu empresa no da turnos.' });
  const { data: actual } = await supabase.from('staff_members').select('id, active').eq('workspace_id', wsId(user)).eq('team_member_id', id).is('deleted_at', null).maybeSingle();
  if (d.atiende) {
    // CV-49: con el plan Gratis atiende una sola persona
    if (!actual?.active && !d.persona_id) {
      const sinLugar = await lugarParaOtroQueAtiende(wsId(user), w?.config);
      if (sinLugar) return json(res, 403, { ok: false, code: 'plan_no_incluye', funcion: 'varios_atienden', error: sinLugar });
    }
    if (actual) {
      if (!actual.active) await supabase.from('staff_members').update({ active: true }).eq('id', actual.id);
      return json(res, 200, { ok: true, atiende: true, persona_id: actual.id });
    }
    if (d.persona_id) {
      const { data: unida, error } = await supabase.from('staff_members').update({ team_member_id: id, email: m.email, active: true }).eq('id', d.persona_id).eq('workspace_id', wsId(user)).is('team_member_id', null).is('deleted_at', null).select('id').maybeSingle();
      if (error) return supaErr(res, error);
      if (!unida) return json(res, 404, { ok: false, error: 'Esa persona ya no está o ya tiene cuenta.' });
      return json(res, 200, { ok: true, atiende: true, persona_id: unida.id });
    }
    const { data: nueva, error } = await supabase
      .from('staff_members')
      .insert({ workspace_id: wsId(user), team_member_id: id, name: m.name || m.email.split('@')[0], email: m.email, working_hours: {}, active: true, display_order: 0 })
      .select('id')
      .single();
    if (error) return supaErr(res, error);
    return json(res, 200, { ok: true, atiende: true, persona_id: nueva.id });
  }
  if (!actual || !actual.active) return json(res, 200, { ok: true, atiende: false });
  const { count } = await supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', wsId(user)).eq('staff_member_id', actual.id).is('deleted_at', null).in('status', OCUPAN).gte('start_at', new Date().toISOString());
  if (count) {
    return json(res, 409, { ok: false, code: 'tiene_turnos', error: `Tiene ${count === 1 ? 'un turno' : `${count} turnos`} por venir. Pasalos a otra persona, o sacala de "Quiénes atienden" en Configurar turnos (ahí se reparten solos).` });
  }
  const { error } = await supabase.from('staff_members').update({ active: false }).eq('id', actual.id);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, atiende: false });
};

/** Quiénes del equipo atienden y quiénes atienden sin cuenta (CV-40, CV-03). */
async function atiendenDe(ws) {
  const { data } = await supabase.from('staff_members').select('id, name, team_member_id, active').eq('workspace_id', ws).is('deleted_at', null);
  const lista = data ?? [];
  return {
    porMiembro: new Map(lista.filter((p) => p.team_member_id && p.active).map((p) => [p.team_member_id, p.id])),
    sinCuenta: lista.filter((p) => !p.team_member_id && p.active).map((p) => ({ id: p.id, nombre: p.name })),
  };
}

/**
 * Reglas del equipo: solo un dueño toca a otro dueño o da el rol de dueño;
 * nadie se saca ni se cambia el rol a sí mismo; siempre queda un dueño.
 * Devuelve el mensaje de error o null.
 */
async function revisarCambioDeMiembro(user, id, { rol, sacar = false, desactivar = false } = {}) {
  const { data: m } = await supabase.from('team_members').select('id, role').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
  if (!m) return { status: 404, error: 'No encontrado' };
  if (m.id === user.memberId && (sacar || desactivar || (rol && rol !== m.role))) {
    return { status: 400, error: 'No podés sacarte ni cambiarte el rol a vos mismo. Pedíselo a otro dueño.' };
  }
  if ((m.role === 'owner' || rol === 'owner') && user.role !== 'owner') {
    return { status: 403, error: 'Solo un dueño puede cambiar a otro dueño o nombrar uno nuevo' };
  }
  if (m.role === 'owner' && (sacar || desactivar || (rol && rol !== 'owner'))) {
    const { count } = await supabase.from('team_members').select('id', { count: 'exact', head: true }).eq('workspace_id', wsId(user)).eq('role', 'owner').eq('status', 'activo').is('deleted_at', null);
    if ((count ?? 0) <= 1) return { status: 400, error: 'La empresa tiene que tener al menos un dueño' };
  }
  return null;
}

export const handleUpdateTeam = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const body = await readBody(req);
  // Un rol propio (FB-G4): la persona toma su base; null lo saca (vuelve al de siempre)
  let propio;
  if (body.rol_personalizado !== undefined) {
    if (body.rol_personalizado === null) propio = null;
    else {
      propio = typeof body.rol_personalizado === 'string' ? await rolPropio(wsId(user), body.rol_personalizado) : null;
      if (!propio) return json(res, 400, { ok: false, error: 'Ese rol no existe' });
      body.roles = [propio.base];
    }
  }
  // Varios roles (P24) o uno solo, como antes
  let roles = null;
  if (body.roles !== undefined) {
    if (!Array.isArray(body.roles) || !body.roles.length || body.roles.length > 4 || body.roles.some((r) => !VALID_ROLES.includes(r))) {
      return json(res, 400, { ok: false, error: 'Rol inválido' });
    }
    roles = ordenarRoles(body.roles);
  } else if (body.role) {
    if (!VALID_ROLES.includes(body.role)) {
      return json(res, 400, { ok: false, error: 'Rol inválido' });
    }
    roles = [body.role];
  }
  const nuevoRol = roles ? rolPrincipal(roles) : undefined;
  const problema = await revisarCambioDeMiembro(user, id, { rol: nuevoRol, desactivar: body.status === 'inactivo' });
  if (problema) return json(res, problema.status, { ok: false, error: problema.error });
  if (roles?.includes('owner') && user.role !== 'owner') return json(res, 403, { ok: false, error: 'Solo un dueño puede nombrar a otro dueño' });
  const patch = {};
  if (roles) {
    patch.role = nuevoRol;
    patch.roles = roles;
    // Elegir un rol de siempre saca el rol propio
    patch.rol_personalizado = propio?.id ?? null;
  } else if (propio === null) {
    patch.rol_personalizado = null;
  }
  if (body.status) {
    if (!['pendiente', 'activo', 'inactivo'].includes(body.status)) {
      return json(res, 400, { ok: false, error: 'Status inválido' });
    }
    patch.status = body.status;
  }
  if (Object.keys(patch).length === 0) {
    return json(res, 400, { ok: false, error: 'Nada que actualizar' });
  }

  const { data, error } = await supabase
    .from('team_members')
    .update(patch)
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select()
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'No encontrado' });
  // El cambio vale desde el próximo pedido de esa persona (sin esperar la caché)
  if (data.firebase_uid) invalidateWsCache(data.firebase_uid);
  json(res, 200, { ok: true, member: data });
};


export const handleRemoveTeam = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const problema = await revisarCambioDeMiembro(user, id, { sacar: true });
  if (problema) return json(res, problema.status, { ok: false, error: problema.error });
  const { data, error } = await supabase
    .from('team_members')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .select('firebase_uid')
    .maybeSingle();
  if (error) return supaErr(res, error);
  // Sus navegadores y celulares dejan de estar anotados para los avisos
  await supabase.from('dispositivos_push').delete().eq('member_id', id).eq('workspace_id', wsId(user));
  // Pierde el acceso en el próximo pedido
  if (data?.firebase_uid) invalidateWsCache(data.firebase_uid);
  json(res, 200, { ok: true });
};


// ─── S.2 — Pending signups (solicitudes de acceso) ─────────────────────────
export const handleListPendingSignups = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data, error } = await supabase
    .from('pending_signups')
    .select('id, firebase_uid, email, display_name, status, attempted_at, last_attempt_at, attempts, decided_at')
    .eq('workspace_id', wsId(user))
    .eq('status', 'pending')
    .order('last_attempt_at', { ascending: false });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, signups: data });
};


export const handleApprovePendingSignup = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const body = await readBody(req);
  const role = String(body.role || 'viewer');
  if (!VALID_ROLES.includes(role)) {
    return json(res, 400, { ok: false, error: `Rol inválido. Válidos: ${VALID_ROLES.join(', ')}` });
  }
  if (role === 'owner' && user.role !== 'owner') {
    return json(res, 403, { ok: false, error: 'Solo un dueño puede sumar a otro dueño' });
  }

  const { data: signup, error: e1 } = await supabase
    .from('pending_signups')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .eq('status', 'pending')
    .maybeSingle();
  if (e1) return supaErr(res, e1);
  if (!signup) return json(res, 404, { ok: false, error: 'Solicitud no encontrada' });

  // Si ese mail ya está en el equipo, aprobar no puede saltarse las reglas del dueño
  if (signup.email) {
    const { data: yaEsta } = await supabase
      .from('team_members')
      .select('id, role, firebase_uid')
      .eq('workspace_id', wsId(user))
      .eq('email', String(signup.email).toLowerCase())
      .is('deleted_at', null)
      .maybeSingle();
    // El mail de una solicitud puede no estar verificado: si ese lugar ya es de
    // otra cuenta, aprobar no se lo puede pasar a quien lo pidió.
    if (yaEsta?.firebase_uid && yaEsta.firebase_uid !== signup.firebase_uid) {
      return json(res, 409, { ok: false, error: 'Ese mail ya es de otra persona del equipo. Si es la misma persona, que entre con su cuenta de siempre.' });
    }
    if (yaEsta && yaEsta.role !== role) {
      const problema = await revisarCambioDeMiembro(user, yaEsta.id, { rol: role });
      if (problema) return json(res, problema.status, { ok: false, error: problema.error });
    }
  }

  // Crear (o restaurar) team_member activo.
  const { data: member, error: e2 } = await supabase
    .from('team_members')
    .upsert(
      {
        workspace_id:  wsId(user),
        firebase_uid:  signup.firebase_uid,
        email:         String(signup.email || "").toLowerCase() || null,
        name:          signup.display_name,
        role,
        roles:         [role],
        status:        'activo',
        invited_by:    user?.email || user?.uid || null,
        invited_at:    new Date().toISOString(),
        accepted_at:   new Date().toISOString(),
        deleted_at:    null,
      },
      { onConflict: 'workspace_id,email' },
    )
    .select()
    .single();
  if (e2) return supaErr(res, e2);

  await supabase
    .from('pending_signups')
    .update({
      status:     'approved',
      decided_at: new Date().toISOString(),
      decided_by: member.id,
    })
    .eq('id', id)
    .eq('workspace_id', wsId(user));

  // Invalidar cache: el próximo request del user resuelve workspace OK.
  invalidateWsCache(signup.firebase_uid);

  // Email al user notificando que tiene acceso (best-effort).
  if (signup.email && mailDelSistemaListo()) {
    // Sin esperar y sin cortar: si falla el link o el mail, la persona ya quedó aprobada (05/10)
    const mail = String(signup.email).toLowerCase();
    Promise.all([supabase.from('workspaces').select('name, commercial_name').eq('id', wsId(user)).maybeSingle(), linkParaContrasena(mail, { invitacion: true })])
      .then(([{ data: w }, link]) =>
        mandarPlantilla('invitacion_equipo', { motivo: 'aprobado', nombre: signup.display_name ?? null, empresa: w?.commercial_name || w?.name || 'tu equipo', rol: role, email: mail, link }, { to: signup.email }),
      )
      .then((r) => !r.ok && console.warn('[team] email approve falló:', r.error))
      .catch((err) => console.warn('[team] email approve falló:', err.message));
  }

  json(res, 200, { ok: true, member });
};


export const handleRejectPendingSignup = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data, error } = await supabase
    .from('pending_signups')
    .update({
      status:     'rejected',
      decided_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Solicitud no encontrada' });
  json(res, 200, { ok: true });
};


/**
 * GET /api/super/pending-signups — TODOS los pending_signups de TODOS los workspaces.
 */
export const handleSuperPendingSignups = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const { data, error } = await supabase
    .from('pending_signups')
    .select('id, workspace_id, firebase_uid, email, display_name, status, attempts, last_attempt_at, attempted_at')
    .eq('status', 'pending')
    .order('last_attempt_at', { ascending: false });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, signups: data ?? [] });
};


/** Qué ven las personas de ventas: todo o solo lo suyo (dueños y administradores). */
export const handleVisibilidad = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  if (req.method === 'PUT') {
    const body = await readBody(req);
    if (!['todo', 'lo_suyo'].includes(body.vendedor_ve)) return json(res, 400, { ok: false, error: 'Elegí "todo" o "lo_suyo"' });
    const { data: w } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
    const config = { ...(w?.config ?? {}), equipo: { ...(w?.config?.equipo ?? {}), vendedor_ve: body.vendedor_ve } };
    const { error } = await guardarConfig(ws, w?.config, config);
    if (error) return supaErr(res, error);
    olvidarVisibilidad(ws);
  }
  json(res, 200, { ok: true, vendedor_ve: await vendedorVe(ws) });
};

/**
 * Qué puede ver cada rol (P49): GET devuelve los permisos, su explicación y
 * los roles con el nombre del rubro; PUT los cambia (dueños y administradores).
 */
export const handlePermisos = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  if (req.method === 'PUT') {
    const booleanos = z.object(Object.fromEntries(Object.keys(PERMISOS).map((k) => [k, z.boolean()]))).partial();
    const datos = validar(res, z.object({ permisos: z.object(Object.fromEntries(ROLES_CON_PERMISOS.map((r) => [r, booleanos]))).partial() }), await readBody(req));
    if (!datos) return;
    const { data: w } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
    const antes = w?.config?.equipo?.permisos ?? {};
    const nuevos = { ...antes };
    for (const [rol, valores] of Object.entries(datos.permisos)) nuevos[rol] = { ...(antes[rol] ?? {}), ...valores };
    const config = { ...(w?.config ?? {}), equipo: { ...(w?.config?.equipo ?? {}), permisos: nuevos } };
    const { error } = await guardarConfig(ws, w?.config, config);
    if (error) return supaErr(res, error);
    olvidarPermisos(ws);
  }
  const { data: w } = await supabase.from('workspaces').select('plantillas, config').eq('id', ws).maybeSingle();
  json(res, 200, {
    ok: true,
    permisos: await permisosDe(ws),
    catalogo: Object.entries(PERMISOS).map(([id, p]) => ({ id, nombre: p.nombre, ayuda: p.ayuda })),
    roles: rolesDe(w ?? {}).filter((r) => ROLES_CON_PERMISOS.includes(r.id)),
  });
};

/** GET /api/team/roles — los roles con los nombres del rubro de la empresa (P24). */
export const handleRolesDelRubro = async (_req, res, _params, _url, user) => {
  const { data: w } = await supabase.from('workspaces').select('plantillas, config').eq('id', wsId(user)).maybeSingle();
  json(res, 200, { ok: true, roles: rolesDe(w ?? {}) });
};

/**
 * POST /api/team/cerrar-sesiones { incluirme? } — CV-158 (11/10): el dueño
 * cierra la sesión de todo el equipo en todos sus dispositivos (por ejemplo,
 * si alguien se fue o se perdió un celular). Por defecto, la suya no. Cada
 * persona vuelve a entrar con su mail o con Google.
 */
export const handleCerrarSesionesEquipo = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner'])) return;
  const d = validar(res, z.object({ incluirme: z.boolean().optional() }), (await readBody(req)) ?? {});
  if (!d) return;
  const ws = wsId(user);
  if (!dentroDelLimite(`cerrar-sesiones-equipo:${ws}`, 5, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Ya cerraste las sesiones hace un rato. Probá de nuevo más tarde.' });
  const { data: miembros, error } = await supabase.from('team_members').select('firebase_uid').eq('workspace_id', ws).eq('status', 'activo').not('firebase_uid', 'is', null);
  if (error) return supaErr(res, error);
  const uids = [...new Set((miembros ?? []).map((m) => m.firebase_uid))].filter((uid) => d.incluirme || uid !== user.uid);
  let cerradas = 0;
  for (const uid of uids) {
    try {
      await getAuth().revokeRefreshTokens(uid);
      cerradas++;
    } catch (e) {
      console.warn('[equipo] no se pudo cerrar la sesión de', uid, e?.message);
    }
    olvidarRevocacion(uid);
    invalidateWsCache(uid);
  }
  await auditar({ user, workspaceId: ws, accion: 'cerrar_sesiones_equipo', detalle: { personas: uids.length, cerradas, incluirme: !!d.incluirme }, req }).catch(() => {});
  json(res, 200, { ok: true, personas: uids.length, cerradas });
};

export const rutas = [
  ['GET', '/api/team/roles', handleRolesDelRubro],
  ['POST', '/api/team/cerrar-sesiones', handleCerrarSesionesEquipo],
  ['GET', '/api/team/visibilidad', handleVisibilidad],
  ['PUT', '/api/team/visibilidad', handleVisibilidad],
  ['GET', '/api/team/permisos', handlePermisos],
  ['PUT', '/api/team/permisos', handlePermisos],
  ['GET', '/api/team', handleListTeam],
  ['PUT', '/api/team/seguridad', handleSeguridadEquipo],
  ['GET', '/api/equipo', handleEquipoCorto],
  ['PATCH', '/api/yo', handleActualizarYo],
  ['PUT', '/api/yo/foto', handleFotoYo],
  ['POST', '/api/team/invite', handleInviteTeam],
  ['GET', '/api/team/pending-signups', handleListPendingSignups],
  ['POST', '/api/team/pending-signups/:id/approve', handleApprovePendingSignup],
  ['POST', '/api/team/pending-signups/:id/reject', handleRejectPendingSignup],
  ['POST', '/api/team/:id/reenviar', handleReenviarInvitacion],
  ['POST', '/api/team/:id/atiende', handleAtiende],
  ['PATCH', '/api/team/:id', handleUpdateTeam],
  ['DELETE', '/api/team/:id', handleRemoveTeam],
  ['GET', '/api/super/pending-signups', handleSuperPendingSignups],
];
