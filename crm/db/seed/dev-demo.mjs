// Empresa Demo (solo desarrollo): "Estudio Sol", estética y peluquería en
// Tandil, con la plantilla Turnos. Datos inventados y realistas, en pesos,
// para capturas y demostraciones. Se entra con duena@demo.test (Carla).
// Se puede correr las veces que haga falta: borra la empresa y la arma de nuevo.
// Con ABRIR_DOMINGO=si también atiende los domingos (ver scripts/seed-comun.mjs).
import { randomBytes } from 'node:crypto';
import { a, abreDomingo, charla, conPlan, diaSemana, q, segunLaHora, whatsappDeEjemplo } from '../scripts/seed-comun.mjs';

const WS = 'd0000000-0000-4000-8000-000000000001';
const CARLA = 'd0000000-0000-4000-8000-0000000000c1'; // la dueña (team_members)
const WHATSAPP = 'd0000000-0000-4000-8000-0000000000a1'; // cuenta de WhatsApp de ejemplo
const DOMINGO = abreDomingo();
const token = () => randomBytes(12).toString('base64url');

const SABADO = [['09:00', '14:00']];
const CORRIDO = [['09:00', '13:00'], ['15:00', '20:00']];

const SERVICIOS = [
  ['s1', 'Corte y brushing', 'corte-y-brushing', 45, 14000, 'Lavado, corte y brushing.', true],
  ['s2', 'Color completo', 'color-completo', 120, 38000, 'Tintura de raíz a puntas. Traé una foto de referencia.', true],
  ['s3', 'Manicura semipermanente', 'manicura-semipermanente', 60, 12000, 'Esmaltado semipermanente con limado y cutículas.', true],
  ['s4', 'Limpieza facial profunda', 'limpieza-facial', 60, 18000, 'Con extracción e hidratación.', true],
  ['s5', 'Depilación láser zona chica', 'depilacion-laser', 30, 9000, 'Primera vez: consulta previa sin cargo.', false],
];

const EQUIPO = [
  ['p1', 'Carla', '#B03A5B', null, 'Estilista'],
  ['p2', 'Sofi', '#0E8A5F', { ...(DOMINGO ? { 0: CORRIDO } : {}), 2: CORRIDO, 3: CORRIDO, 4: CORRIDO, 5: CORRIDO, 6: SABADO }, 'Estilista'],
  ['p3', 'Nico', '#0369A1', { ...(DOMINGO ? { 0: CORRIDO } : {}), 1: CORRIDO, 2: CORRIDO, 3: CORRIDO, 4: CORRIDO, 5: CORRIDO }, 'Manicuría'],
];

const CLIENTES = [
  ['c1', 'Valentina Ríos', '+5492494000100', 'valen.rios@example.com'],
  ['c2', 'Julieta Moreno', '+5492494000101', null],
  ['c3', 'Florencia Díaz', '+5492494000102', 'flor.diaz@example.com'],
  ['c4', 'Martina Acosta', '+5492494000103', null],
  ['c5', 'Lucía Fernández', '+5492494000104', 'lu.fernandez@example.com'],
  ['c6', 'Camila Sosa', '+5492494000105', null],
  ['c7', 'Agustina Pereyra', '+5492494000106', null],
  ['c8', 'Rocío Giménez', '+5492494000107', 'rocio.g@example.com'],
  ['c9', 'Paula Benítez', '+5492494000108', null],
  ['c10', 'Sol Medina', '+5492494000109', null],
  ['c11', 'Carolina Ruiz', '+5492494000110', 'caro.ruiz@example.com'],
  ['c12', 'Milagros Herrera', '+5492494000111', null],
  ['c13', 'Tomás Castro', '+5492494000112', null],
  ['c14', 'Brenda López', '+5492494000113', null],
  ['c15', 'Micaela Romero', '+5492494000114', null],
  ['c16', 'Antonella Vega', '+5492494000115', 'anto.vega@example.com'],
  ['c17', 'Daniela Quiroga', '+5492494000116', null],
  ['c18', 'Ignacio Paz', '+5492494000117', null],
  ['c19', 'Victoria Luna', '+5492494000118', null],
  ['c20', 'Natalia Correa', '+5492494000119', 'nati.correa@example.com'],
  ['c21', 'Josefina Ortiz', '+5492494000120', null],
  ['c22', 'Candela Suárez', '+5492494000121', null],
];

// Más clientas inventadas para que el historial sea creíble (siempre las mismas)
const NOMBRES = ['Abril', 'Belén', 'Carla', 'Delfina', 'Emilia', 'Florencia', 'Guadalupe', 'Jazmín', 'Lara', 'Magalí', 'Noelia', 'Pilar', 'Renata', 'Sofía', 'Trinidad', 'Ximena', 'Martín', 'Lucas', 'Juana', 'Mora'];
const APELLIDOS = ['Álvarez', 'Bianchi', 'Cabrera', 'Domínguez', 'Escobar', 'Figueroa', 'Godoy', 'Ibarra', 'Juárez', 'Ledesma', 'Maidana', 'Navarro', 'Ojeda', 'Peralta', 'Rivero', 'Toledo'];
for (let i = 0; i < 70; i++) {
  const nombre = `${NOMBRES[(i * 7) % NOMBRES.length]} ${APELLIDOS[(i * 5 + Math.floor(i / 16)) % APELLIDOS.length]}`;
  if (CLIENTES.some((c) => c[1] === nombre)) continue;
  CLIENTES.push([`c${23 + i}`, nombre, `+5492494001${String(i).padStart(3, '0')}`, null]);
}

// Clientas que venían seguido y hace más de un mes no vuelven ("Para recuperar")
const ANTIGUAS = [
  ['a1', 'Marina Sosa', '+5492494000122', null, [-120, -92, -63], 's2', 'p1'],
  ['a2', 'Paula Iglesias', '+5492494000123', null, [-100, -80, -58, -41], 's3', 'p2'],
  ['a3', 'Rocío Blanco', '+5492494000124', 'rocio.blanco@example.com', [-75, -52], 's1', 'p3'],
];

// Historial de las últimas semanas (para Reportes): al azar pero siempre igual
function azar(semilla) {
  let t = semilla;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
function historial() {
  const r = azar(20260925);
  const elegir = (xs) => xs[Math.floor(r() * xs.length)];
  const trabaja = { p1: [1, 2, 3, 4, 5, 6], p2: [2, 3, 4, 5, 6], p3: [1, 2, 3, 4, 5] };
  const servicios = { p1: ['s2', 's4', 's2', 's4', 's5'], p2: ['s3', 's3', 's3', 's5'], p3: ['s1', 's1', 's1', 's2'] };
  // Las clientas que vuelven aparecen más seguido que las nuevas
  const clientes = CLIENTES.map((c, i) => [c[0], i < 14 ? 2 : 1]).flatMap(([k, peso]) => Array(peso).fill(k));
  // Horarios ya tomados por los turnos de ejemplo de esta semana
  const tomados = TURNOS.map(([n, hora, , s, p]) => {
    const ini = Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
    return { n, p, ini, fin: ini + SERVICIOS.find((x) => x[0] === s)[3] };
  });
  const out = [];
  for (let n = -42; n <= 7; n++) {
    if (n === 0) continue; // hoy lo arman los turnos de ejemplo
    const futuro = n > 0;
    const dow = diaSemana(n);
    for (const p of ['p1', 'p2', 'p3']) {
      if (!trabaja[p].includes(dow)) continue;
      let min = 9 * 60 + (r() < 0.5 ? 0 : 30);
      const fin = dow === 6 ? 14 * 60 : 20 * 60;
      while (min < fin - 60) {
        if (dow !== 6 && min >= 13 * 60 && min < 15 * 60) min = 15 * 60;
        // Más adelante, la agenda está menos llena (todavía no reservaron)
        if (r() < (futuro ? 0.3 + n * 0.07 : 0.35)) {
          min += 30; // hueco libre
          continue;
        }
        const s = elegir(servicios[p]);
        const dur = SERVICIOS.find((x) => x[0] === s)[3];
        if (tomados.some((t) => t.n === n && t.p === p && min < t.fin && min + dur > t.ini)) {
          min += 30;
          continue;
        }
        const x = r();
        // Lo que viene ya está confirmado (confirmación automática): los "para
        // confirmar" son solo los de TURNOS, como en la maqueta ("2 por confirmar")
        const estado = futuro ? 'confirmed' : x < 0.07 ? 'no_show' : x < 0.15 ? 'cancelled' : 'completed';
        const y = r();
        const origen = y < 0.55 ? 'web' : y < 0.9 ? 'manual' : 'whatsapp';
        const hora = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
        out.push([n, hora, elegir(clientes), s, p, estado, origen]);
        min += Math.ceil(dur / 30) * 30;
      }
    }
  }
  return out;
}

// [día desde hoy, hora, cliente, servicio, persona, estado, origen, nota]
// Lo de hoy que ya terminó se carga como "vino" (segunLaHora): no queda sin marcar.
const TURNOS = [
  [-3, '09:30', 'c1', 's1', 'p3', 'completed', 'manual'],
  [-3, '10:00', 'c4', 's3', 'p2', 'completed', 'web'],
  [-3, '16:00', 'c9', 's4', 'p1', 'no_show', 'web'],
  [-2, '11:00', 'c2', 's2', 'p1', 'completed', 'manual'],
  [-2, '15:30', 'c10', 's1', 'p3', 'completed', 'web'],
  [-1, '09:00', 'c6', 's3', 'p2', 'completed', 'manual'],
  [-1, '17:00', 'c11', 's4', 'p1', 'completed', 'web'],
  // Hoy: 11 turnos, 2 para confirmar, 1 cancelado y huecos libres en la tarde
  [0, '09:00', 'c3', 's1', 'p3', 'confirmed', 'web'],
  [0, '09:30', 'c5', 's3', 'p2', 'confirmed', 'manual', 'Quiere probar un color nude'],
  [0, '10:00', 'c7', 's2', 'p1', 'confirmed', 'manual'],
  [0, '11:00', 'c15', 's1', 'p3', 'confirmed', 'web'],
  [0, '11:30', 'c12', 's4', 'p2', 'pending_confirmation', 'whatsapp'],
  [0, '12:15', 'c18', 's1', 'p3', 'confirmed', 'manual'],
  [0, '15:00', 'c8', 's4', 'p1', 'confirmed', 'web'],
  [0, '15:30', 'c20', 's3', 'p2', 'confirmed', 'web'],
  [0, '16:30', 'c14', 's3', 'p2', 'pending_confirmation', 'web'],
  [0, '17:00', 'c19', 's2', 'p1', 'confirmed', 'web', 'Trae foto de referencia'],
  [0, '17:30', 'c13', 's1', 'p3', 'confirmed', 'manual'],
  [0, '18:30', 'c1', 's1', 'p3', 'cancelled', 'web'],
  [1, '09:30', 'c2', 's3', 'p2', 'confirmed', 'web'],
  [1, '10:00', 'c9', 's1', 'p3', 'pending_confirmation', 'web'],
  [1, '15:30', 'c4', 's4', 'p1', 'confirmed', 'manual'],
  [2, '11:00', 'c6', 's2', 'p1', 'confirmed', 'web'],
  [2, '16:00', 'c11', 's3', 'p2', 'confirmed', 'web'],
  [3, '09:00', 'c10', 's1', 'p3', 'confirmed', 'manual'],
  [4, '10:30', 'c5', 's4', 'p1', 'confirmed', 'web'],
  [6, '12:00', 'c3', 's3', 'p2', 'confirmed', 'web'],
];

export default async function ({ sql }) {
  const hist = historial(); // antes de sumar a las antiguas
  const ids = {};
  const id = (k) => (ids[k] ??= crypto.randomUUID());

  const config = {
    turnos: {
      // Bloque 15: el tipo de negocio queda elegido (como al registrarse)
      tipo: 'servicios',
      horarios: { 0: DOMINGO ? CORRIDO : [], 1: CORRIDO, 2: CORRIDO, 3: CORRIDO, 4: CORRIDO, 5: CORRIDO, 6: SABADO },
      intervalo: 30,
      anticipacion_horas: 2,
      dias_adelante: 30,
      confirmacion: 'auto',
      mensaje: 'Si no podés venir, cancelalo desde tu link así otra persona aprovecha el horario. ¡Gracias!',
    },
    negocio: { descripcion: 'Peluquería, uñas y estética en el centro de Tandil.', ciudad: 'Tandil' },
  };

  const filas = [];
  // Las tablas con RESTRICT primero, después la empresa (el resto cae en cascada)
  for (const t of ['appointments', 'tasks', 'projects', 'reuniones', 'mensajes', 'conversaciones', 'leads', 'contacts']) {
    filas.push(`delete from public.${t} where workspace_id = '${WS}';`);
  }
  filas.push(`delete from public.workspaces where id = '${WS}';`);
  filas.push(`insert into public.workspaces (id, name, slug, commercial_name, brand_color, primary_module, sales_enabled, appointments_enabled, ai_features_enabled, business_type, plantillas, config)
values ('${WS}', 'Estudio Sol', 'estudio-sol', 'Estudio Sol', '#B03A5B', 'appointments', false, true, true, 'turnos', '{turnos}', ${q(JSON.stringify(config))}::jsonb);`);
  filas.push(`insert into public.team_members (id, workspace_id, email, name, role, status, firebase_uid, invited_at, accepted_at)
values ('${CARLA}', '${WS}', 'duena@demo.test', 'Carla', 'owner', 'activo', 'dev-demo', now(), now());`);
  // Plan del catálogo (antes quedaba sin plan: dev-super-admin se lo ponía y este seed lo borraba)
  filas.push(conPlan(WS, 'negocio'));
  filas.push(`insert into public.tenant_modules (workspace_id, module_key, enabled) values ('${WS}', 'appointments', true);`);
  // El agente prendido en el WhatsApp de ejemplo (como en una cuenta que ya lo usa)
  filas.push(`insert into public.ai_settings (workspace_id, module_key, preferred_provider, provider_chain, auto_reply_per_waba) values ('${WS}', 'sales', 'openai', '{openai}', '{"cuenta:${WHATSAPP}": true}');`);

  SERVICIOS.forEach(([k, nombre, slug, dur, precio, desc, online], i) =>
    filas.push(`insert into public.services (id, workspace_id, name, slug, duration_minutes, price, currency, description, active, reserva_online, display_order)
values ('${id(k)}', '${WS}', ${q(nombre)}, ${q(slug)}, ${dur}, ${precio}, 'ARS', ${q(desc)}, true, ${online}, ${i});`),
  );
  EQUIPO.forEach(([k, nombre, color, horas, rol], i) =>
    filas.push(`insert into public.staff_members (id, workspace_id, name, color, working_hours, active, display_order, descripcion)
values ('${id(k)}', '${WS}', ${q(nombre)}, ${q(color)}, ${q(JSON.stringify(horas ?? {}))}::jsonb, true, ${i}, ${q(rol)});`),
  );
  for (const [k, nombre, tel, mail] of ANTIGUAS) if (!CLIENTES.some((c) => c[0] === k)) CLIENTES.push([k, nombre, tel, mail]);
  CLIENTES.forEach(([k, nombre, tel, mail], i) =>
    filas.push(`insert into public.contacts (id, workspace_id, name, phone, email, source, ciudad, created_at)
values ('${id(k)}', '${WS}', ${q(nombre)}, ${q(tel)}, ${q(mail)}, '${i % 3 ? 'otro' : 'whatsapp'}', 'Tandil', now() - interval '${Math.max(1, 120 - i)} days');`),
  );

  const turnosViejos = ANTIGUAS.flatMap(([k, , , , dias, s, p]) => dias.map((n) => [n, '11:00', k, s, p, 'completed', 'manual']));
  for (const [n, hora, c, s, p, estado, origen, nota] of [...hist, ...turnosViejos, ...TURNOS]) {
    // Si ese día la persona no trabaja, igual se carga (es un ejemplo)
    const serv = SERVICIOS.find((x) => x[0] === s);
    const cli = CLIENTES.find((x) => x[0] === c);
    const ini = a(n, hora);
    const fin = new Date(new Date(ini).getTime() + serv[3] * 60_000).toISOString();
    if (diaSemana(n) === 0 && !DOMINGO) continue; // los domingos no se atiende
    const est = segunLaHora(estado, fin);
    filas.push(`insert into public.appointments (workspace_id, contact_id, contact_name_snapshot, contact_phone_snapshot, service_id, staff_member_id, start_at, end_at, status, source, notes, token, cancellation_reason, created_at)
values ('${WS}', '${id(c)}', ${q(cli[1])}, ${q(cli[2])}, '${id(s)}', '${id(p)}', '${ini}', '${fin}', '${est}', '${origen}', ${q(nota)}, '${token()}', ${est === 'cancelled' ? "'Lo canceló el cliente'" : 'null'}, '${ini}'::timestamptz - interval '${1 + (Math.abs(n * 7 + hora.charCodeAt(1)) % 9)} days');`);
  }

  // WhatsApp de ejemplo con charlas: cuatro esperan respuesta y dos ya están respondidas
  filas.push(whatsappDeEjemplo(WS, { id: WHATSAPP, nombre: 'WhatsApp Estudio Sol', numero: '+54 9 249 400-0001' }));
  const cliente = (k) => {
    const c = CLIENTES.find((x) => x[0] === k);
    return { tel: c[2], contacto: id(k), perfil: c[1] };
  };
  const CHARLAS = [
    // La del agente reservando un turno solo (es la captura del inicio del sitio)
    ['c2', [[15, 'in', 'Hola! ¿Tienen turno para manicura semipermanente esta semana?'], [14, 'out', '¡Hola Julieta! Sí: el miércoles a las 10:30 o el jueves a las 17:00 con Sofi. ¿Cuál te queda mejor?', 'bot'], [10, 'in', 'El jueves a las 17 👌'], [9, 'out', 'Listo, quedaste el jueves a las 17:00 con Sofi para manicura semipermanente. Te mando un recordatorio el día anterior.', 'bot']]],
    ['c3', [[26 * 60, 'in', 'Hola! ¿Cómo andan? Quería saber si tienen lugar para color esta semana'], [26 * 60 - 12, 'out', '¡Hola Flor! Sí, el martes a las 11 o el jueves a las 16. ¿Cuál te queda mejor?'], [24, 'in', '¿El jueves a las 16 sigue libre? Si es así lo tomo 🙌']]],
    ['c6', [[70, 'in', 'Buenas, ¿cuánto sale la limpieza facial profunda?'], [68, 'in', '¿Y tienen algún día a la tarde?']]],
    ['c12', [[45, 'in', 'Hola, saqué turno para hoy 11:30 para limpieza facial. ¿Me lo confirmás? 😊']]],
    ['c4', [[3 * 60 + 5, 'in', 'Hola Carla, ¿puedo pasar el turno del lunes al miércoles? Me surgió algo en el trabajo']]],
    ['c1', [[2 * 60 + 30, 'in', 'Perdón, hoy no llego al turno de las 18:30. Lo cancelé desde el link'], [2 * 60 + 10, 'out', '¡No hay problema, Valen! ¿Te guardo uno para el jueves a la tarde?', 'Carla'], [2 * 60, 'in', 'Sí, dale, el jueves después de las 17'], [110, 'out', 'Listo, quedaste el jueves 17:30 con Nico. ¡Gracias por avisar!', 'Carla']]],
    ['c8', [[22 * 60, 'in', '¿A qué hora era mi turno de mañana?'], [22 * 60 - 1, 'out', '¡Hola Rocío! Tu turno es mañana a las 15:00: Limpieza facial profunda con Carla. Si no podés venir, cancelalo desde tu link.', 'bot']]],
  ];
  CHARLAS.forEach(([k, msgs], i) => filas.push(charla(WS, WHATSAPP, cliente(k), msgs, `seed-sol-${i}`)));

  // Tareas de la dueña: dos vencidas y dos para hoy
  filas.push(`insert into public.tasks (workspace_id, title, due_date, status, priority, contact_id, assigned_to, created_at) values
('${WS}', 'Pedir tintura rubio ceniza al proveedor', ${q(a(-2, '10:00'))}, 'pendiente', 'alta', null, '${CARLA}', now() - interval '5 days'),
('${WS}', 'Pasarle a Martina el turno del lunes al miércoles', ${q(a(-1, '18:00'))}, 'pendiente', 'media', '${id('c4')}', '${CARLA}', now() - interval '1 day'),
('${WS}', 'Escribirle a Marina Sosa para ofrecerle un turno de color', ${q(a(0, '12:00'))}, 'pendiente', 'media', '${id('a1')}', '${CARLA}', now() - interval '2 days'),
('${WS}', 'Subir a Instagram las fotos de los trabajos de la semana', ${q(a(0, '19:00'))}, 'pendiente', 'baja', null, '${CARLA}', now() - interval '1 day'),
('${WS}', 'Reponer esmaltes semipermanentes', ${q(a(2, '10:00'))}, 'pendiente', 'media', null, '${CARLA}', now() - interval '1 day');`);

  // Avisos recientes para la campanita
  filas.push(`insert into public.notificaciones (workspace_id, tipo, titulo, cuerpo, link, created_at) values
('${WS}', 'turno', 'Turno para confirmar: Brenda López', 'Manicura semipermanente · hoy 16:30', '/crm/turnos', now() - interval '25 minutes'),
('${WS}', 'turno', 'Turno para confirmar: Milagros Herrera', 'Limpieza facial profunda · hoy 11:30', '/crm/turnos', now() - interval '50 minutes'),
('${WS}', 'turno', 'Valentina Ríos canceló su turno', 'Corte y brushing · hoy 18:30. El horario quedó libre.', '/crm/turnos', now() - interval '2 hours'),
('${WS}', 'turno', 'Turno nuevo: Rocío Giménez', 'Limpieza facial profunda · hoy 15:00', '/crm/turnos', now() - interval '1 day');`);

  // Bloque 15: lo de ejemplo ya está visto (el contador del menú arranca en cero)
  filas.push(`update public.appointments set visto_at = now() where workspace_id = '${WS}' and visto_at is null;`);
  await sql(filas.join('\n'));
}
