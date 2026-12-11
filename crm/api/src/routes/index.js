// Todas las rutas privadas (requieren login). Cada módulo exporta las suyas.
import { rutas as r_feedback } from './feedback-beta.js';
import { rutas as r_bienvenida_beta } from './bienvenida-beta.js';
import { puedeEscribir, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json } from '../lib/http.js';
import { rutas as r_contacts } from './contacts.js';
import { rutas as r_leads } from './leads.js';
import { rutas as r_projects } from './projects.js';
import { rutas as r_pedidos } from './pedidos.js';
import { rutas as r_ver_como } from './ver-como.js';
import { rutas as r_propiedades_pagina } from './propiedades-pagina.js';
import { rutas as r_products } from './products.js';
import { rutas as r_productos_ventas } from './productos-ventas.js';
import { rutas as r_unfurl } from './unfurl.js';
import { rutas as r_tasks } from './tasks.js';
import { rutas as r_branding } from './branding.js';
import { rutas as r_snippets } from './snippets.js';
import { rutas as r_team } from './team.js';
import { rutas as r_roles } from './roles.js';
import { rutas as r_integrations } from './integrations.js';
import { rutas as r_google } from './google.js';
import { rutas as r_meta } from './meta.js';
import { rutas as r_email } from './email.js';
import { rutas as r_canales } from './canales.js';
import { rutas as r_comentarios } from './comentarios.js';
import { rutas as r_workspace } from './workspace.js';
import { rutas as r_turnos } from './turnos.js';
import { rutas as r_clases_fijas } from './clases-fijas.js';
import { rutas as r_salon } from './salon.js';
import { rutas as r_turnos_entrantes } from './turnos-entrantes.js';
import { rutas as r_fidelidad } from './fidelidad.js';
import { rutas as r_preferencias } from './preferencias.js';
import { rutas as r_super } from './super.js';
import { rutas as r_super_panel } from './super-panel.js';
import { rutas as r_super_preguntar } from './super-preguntar.js';
import { rutas as r_equipo_halyon } from './equipo-halyon.js';
import { rutas as r_soporte_panel } from './soporte-panel.js';
import { rutas as r_notas } from './notas.js';
import { rutas as r_conversaciones } from './conversaciones.js';
import { rutas as r_embudo_entrada } from './embudo-entrada.js';
import { rutas as r_cupones } from './cupones.js';
import { rutas as r_promociones } from './promociones.js';
import { rutas as r_cuenta } from './cuenta-corriente.js';
import { rutas as r_charla_prueba } from './charla-prueba.js';
import { rutas as r_super_demos } from './super-demos.js';
import { rutas as r_super_seguridad } from './super-seguridad.js';
import { rutas as r_bot_charla } from './bot-charla.js';
import { rutas as r_cotizacion } from './cotizacion.js';
import { rutas as r_clima } from './clima.js';
import { rutas as r_lugares } from './lugares.js';
import { rutas as r_reuniones } from './reuniones.js';
import { rutas as r_notificaciones } from './notificaciones.js';
import { rutas as r_avisos } from './avisos.js';
import { rutas as r_hoy } from './hoy.js';
import { rutas as r_ia_todos } from './ia-todos.js';
import { rutas as r_reportes } from './reportes.js';
import { rutas as r_ajustes } from './ajustes.js';
import { rutas as r_negocio } from './negocio.js';
import { rutas as r_tickets } from './tickets.js';
import { rutas as r_plantillas_wa } from './plantillas-whatsapp.js';
import { rutas as r_buscar } from './buscar.js';
import { rutas as r_calendario } from './calendario.js';
import { rutas as r_eventos } from '../services/tiempo-real.js';

/**
 * Productos y Reservas quedan ocultos hasta que un cliente los pida: sus
 * rutas solo andan si el Super Admin prendió el módulo, y para escribir hace
 * falta un rol que escriba.
 */
function soloConModulo(bandera, rutas, oTambien = null, { soloGestion = false } = {}) {
  return rutas.map(([metodo, ruta, handler]) => [
    metodo,
    ruta,
    async (req, res, params, url, user) => {
      const { data } = await supabase.from('workspaces').select(oTambien ? `${bandera}, ${oTambien}` : bandera).eq('id', wsId(user)).maybeSingle();
      if (!data?.[bandera] && !(oTambien && data?.[oTambien])) return json(res, 403, { ok: false, error: 'Tu empresa no tiene este módulo' });
      if (metodo !== 'GET' && !puedeEscribir(user, res)) return;
      // El catálogo lo carga quien administra (como el menú); el resto lo lee para mandarlo por chat
      if (metodo !== 'GET' && soloGestion && !['owner', 'admin'].includes(user?.role)) return json(res, 403, { ok: false, error: 'El catálogo lo carga quien administra el CRM' });
      return handler(req, res, params, url, user);
    },
  ]);
}

export const ROUTES = [
  ...r_feedback,
  ...r_bienvenida_beta,
  ...r_clima,
  ...r_lugares,
  ...r_buscar,
  ...r_calendario,
  ...r_contacts,
  ...r_leads,
  ...r_projects,
  // CV-170: Pedidos (se prende por empresa en config.pedidos.usar)
  ...r_pedidos,
  // CV-223: la empresa de pruebas de Halyon ("Ver como")
  ...r_ver_como,
  ...r_propiedades_pagina,
  // Productos (V1, Bloque 11): para quien vende (sales_enabled) o si Halyon lo prendió aparte
  ...soloConModulo('products_enabled', [...r_productos_ventas, ...r_products], 'sales_enabled', { soloGestion: true }),
  ...r_unfurl,
  ...r_tasks,
  ...r_branding,
  ...r_snippets,
  ...r_team,
  ...r_roles,
  // Primero las integraciones con ruta propia; después la genérica de IA (/api/integrations/:provider)
  ...r_google,
  ...r_meta,
  ...r_email,
  ...r_canales,
  ...r_comentarios,
  ...r_integrations,
  ...r_workspace,
  // Turnos y reservas (Bloque 12): antes que /api/turnos/:id, que si no se queda con estas rutas
  ...r_clases_fijas,
  ...r_turnos_entrantes,
  ...r_salon,
  ...r_fidelidad,
  ...r_preferencias,
  ...r_turnos,
  ...r_super,
  ...r_super_panel,
  // CV-74: Pipo dentro del Super Admin (solo lectura)
  ...r_super_preguntar,
  // Equipo de Halyon (solo Super Admin) y panel de soporte (CV-19)
  ...r_equipo_halyon,
  ...r_soporte_panel,
  ...r_notas,
  // Charlas de prueba de las empresas demo (antes que /api/conversaciones/:id)
  ...r_charla_prueba,
  ...r_super_demos,
  ...r_super_seguridad,
  ...r_bot_charla,
  // CV-129: antes que /api/conversaciones/:id
  ...r_embudo_entrada,
  ...r_cupones,
  // CV-210: promos automáticas
  ...r_promociones,
  ...r_cuenta,
  ...r_conversaciones,
  ...r_cotizacion,
  ...r_reuniones,
  ...r_notificaciones,
  ...r_avisos,
  ...r_hoy,
  ...r_ia_todos,
  ...r_reportes,
  ...r_ajustes,
  ...r_negocio,
  ...r_tickets,
  ...r_plantillas_wa,
  // CV-30: el canal de avisos al instante
  ...r_eventos,
];
