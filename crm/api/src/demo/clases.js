// Demo de clases para mostrar a clientes: "Raíz Pilates Studio", de Tandil
// (inventada). Clases con cupo (reformer, mat y stretching), alumnos fijos con
// su plan semanal, clases sueltas, asistencia de las últimas semanas, una
// clase llena hoy, dos inscripciones para aprobar, charlas atendidas por el
// agente, tarjetas de fidelidad y tareas.
import { randomBytes } from 'node:crypto';
import { a, azar, diaSemana, haceDias, hace, idDemo, mas, mensajesDeCharla } from './comun.js';

export const N = 12;
const ID = (k) => idDemo(N, k);
const token = () => randomBytes(12).toString('base64url');

export const EMPRESA = {
  clave: 'clases',
  n: N,
  nombre: 'Raíz Pilates Studio',
  slug: 'raiz-pilates',
  plantillas: ['turnos'],
  color: '#5E6B3A',
  logo: 'raiz.jpg',
  rubro: 'Clases',
};

export const EQUIPO = [
  [1, 'Sofía Lanús', 'duena@raiz.demo.example.com', 'owner', 'Dueña y profe: las clases, los alumnos, la plata y Reportes'],
  [2, 'Romina Paz', 'admin@raiz.demo.example.com', 'admin', 'Administración: inscripciones, cobros y charlas'],
  [3, 'Tomás Gil', 'tomas@raiz.demo.example.com', 'operador', 'Profe: sus clases y la asistencia'],
];
const SOFI = ID(1);
const ROMI = ID(2);

const DIA = [['07:30', '21:00']];
const PLANES = [
  { id: 'plan-1', nombre: '1 vez por semana', veces: 1, precio: 32000, moneda: 'ARS', detalle: 'Reformer', activo: true },
  { id: 'plan-2', nombre: '2 veces por semana', veces: 2, precio: 56000, moneda: 'ARS', detalle: 'Reformer', activo: true },
  { id: 'plan-3', nombre: '3 veces por semana', veces: 3, precio: 75000, moneda: 'ARS', detalle: 'Reformer', activo: true },
];

export function config() {
  return {
    turnos: {
      tipo: 'clases',
      horarios: { 0: [], 1: DIA, 2: DIA, 3: DIA, 4: DIA, 5: DIA, 6: [['09:00', '13:00']] },
      intervalo: 30,
      anticipacion_horas: 1,
      dias_adelante: 14,
      confirmacion: 'auto',
      recordatorio: true,
      mensaje: 'Traé medias antideslizantes. Si no podés venir, liberá tu lugar desde el link.',
      planes: PLANES,
    },
    fidelidad: { activa: true, tipo: 'sellos', meta: 10, premio: 'Una clase de reformer de regalo' },
    negocio: { descripcion: 'Estudio de pilates reformer y mat, con grupos reducidos.', ciudad: 'Tandil' },
    pagina: {
      bienvenida: 'Elegí la clase, mirá los lugares que quedan y anotate. Grupos de hasta 6 personas en reformer.',
      direccion: 'Sarmiento 1020, Tandil',
      whatsapp: '+54 9 249 400-0300',
      instagram: 'raiz.pilates',
      mostrar_precios: true,
      mostrar_horarios: true,
    },
  };
}

export const INFO = `Lo que tenés que saber de Raíz Pilates Studio:
- Estamos en Sarmiento 1020, Tandil. Profes: Sofía (la dueña) y Tomás.
- Clases: Pilates reformer (50 minutos, hasta 6 personas, $ 9.500 la clase suelta), Pilates mat (60 minutos, hasta 12, $ 6.500) y Stretching y movilidad (45 minutos, $ 5.500).
- Planes mensuales de reformer: 1 vez por semana $ 32.000, 2 veces $ 56.000, 3 veces $ 75.000. Con un plan tenés tu lugar fijo en los mismos días y horarios.
- La primera clase de reformer es de prueba, a mitad de precio. No hace falta experiencia; avisá si tenés alguna lesión.
- Traer medias antideslizantes (también las vendemos a $ 6.000) y una botella de agua.
- Para faltar a una clase del plan, avisá desde tu link hasta 2 horas antes y la recuperás en la semana.
- Formas de pago: transferencia, efectivo o tarjeta.`;

// [k, nombre, slug, minutos, precio, cupo, horarios fijos {día: [horas]}, descripción]
const LV = (horas) => ({ 1: horas, 3: horas, 5: horas });
const MJ = (horas) => ({ 2: horas, 4: horas });
const CLASES = [
  [300, 'Pilates reformer', 'pilates-reformer', 50, 9500, 6, { ...LV(['08:00', '09:00', '18:00', '19:00']), ...MJ(['09:00', '18:30', '19:30']), 6: ['10:00'] }, 'Grupos de hasta 6 personas, con máquinas. Para todos los niveles.'],
  [301, 'Pilates mat', 'pilates-mat', 60, 6500, 12, { ...MJ(['08:00', '20:00']), 6: ['11:00'] }, 'En colchoneta, con elementos. Fortalece el centro y mejora la postura.'],
  [302, 'Stretching y movilidad', 'stretching', 45, 5500, 10, { 1: ['12:30'], 3: ['12:30'] }, 'Para soltar el cuerpo después del trabajo.'],
  [303, 'Clase particular', 'clase-particular', 60, 18000, null, null, 'Uno a uno, en reformer, con Sofía o Tomás.'],
];
const clase = (k) => CLASES.find((c) => c[0] === k);
const PROFES = [
  [200, 'Sofía', '#5E6B3A', 'Profe y dueña', null],
  [201, 'Tomás', '#B7792B', 'Profe', 3],
];

const NOMBRES = ['Julia Méndez', 'Pablo Arce', 'Carolina Vidal', 'Luciana Rey', 'Matías Funes', 'Gabriela Soto', 'Inés Barreto', 'Hernán Prieto', 'Verónica Salas', 'Ailén Campos', 'Santiago Roldán', 'Marisa Leiva', 'Eugenia Paz', 'Diego Ferrari', 'Romina Ávila', 'Cecilia Núñez', 'Laura Gentile', 'Mariano Costa', 'Silvina Ruiz', 'Andrea Bustos', 'Lorena Maciel', 'Patricia Olivera', 'Daniela Sorbi', 'Florencia Arias', 'Gisela Montes', 'Natalia Bravo', 'Ezequiel Rojas', 'Mónica Ledesma', 'Valeria Ponce', 'Carla Ibáñez', 'Agustina Medina', 'Sabrina López', 'Rosana Figueroa', 'Leandro Sosa', 'Martina Ojeda', 'Belén Aguirre', 'Gustavo Lima', 'Virginia Paredes', 'Teresa Vega', 'Nora Correa'];
const tel = (i) => `+54924940${String(50000 + i * 211).slice(-5)}`;
const ALUMNOS = NOMBRES.map((nombre, i) => ({ k: 500 + i, nombre, tel: tel(i), ig: { 3: 'lu.rey.tdl', 9: 'ailencampos', 24: 'gise.montes' }[i] ?? null }));

// Alumnos fijos: [alumno, plan, [[clase, día, hora]...], estado]
const R = 300;
const FIJOS = [
  [1, 'plan-2', [[R, 1, '19:00'], [R, 3, '19:00']]],
  [2, 'plan-2', [[R, 1, '08:00'], [R, 5, '08:00']]],
  [3, 'plan-3', [[R, 1, '18:00'], [R, 3, '18:00'], [R, 5, '18:00']]],
  [4, 'plan-1', [[R, 2, '19:30']]],
  [5, 'plan-2', [[R, 2, '09:00'], [R, 4, '09:00']]],
  [6, 'plan-2', [[R, 1, '09:00'], [R, 3, '09:00']]],
  [7, 'plan-1', [[R, 6, '10:00']]],
  [8, 'plan-2', [[R, 2, '18:30'], [R, 4, '18:30']]],
  [9, 'plan-3', [[R, 1, '19:00'], [R, 3, '19:00'], [R, 5, '19:00']]],
  [10, 'plan-2', [[R, 1, '18:00'], [R, 3, '18:00']]],
  [11, 'plan-1', [[R, 4, '19:30']]],
  [12, 'plan-2', [[R, 3, '08:00'], [R, 5, '08:00']]],
  [13, 'plan-2', [[R, 2, '19:30'], [R, 4, '19:30']]],
  [14, 'plan-1', [[R, 5, '09:00']]],
  [15, 'plan-2', [[R, 1, '19:00'], [R, 5, '19:00']]],
  [16, 'plan-2', [[R, 2, '09:00'], [R, 4, '09:00']]],
  [17, 'plan-1', [[R, 3, '19:00']]],
  [18, 'plan-2', [[R, 1, '09:00'], [R, 5, '09:00']]],
  // Pidieron entrar por la página: esperan que los apruebes
  [30, 'plan-2', [[R, 2, '18:30'], [R, 4, '18:30']], 'pendiente'],
  [31, 'plan-1', [[R, 6, '10:00']], 'pendiente'],
];
const plan = (id) => PLANES.find((p) => p.id === id);

function sesiones(ws) {
  const r = azar(20261012);
  const turnos = [];
  // Los que vienen a clases sueltas (sin plan): ni los fijos, ni los que esperan aprobación, ni Julia (operada)
  const sueltos = ALUMNOS.map((_, i) => i).filter((i) => i >= 19 && i !== 30 && i !== 31);
  const fijosDe = (k, dow, hora) => FIJOS.filter((f) => (f[3] ?? 'activa') === 'activa' && f[2].some(([c, d, h]) => c === k && d === dow && h === hora));
  const turno = (n, hora, k, al, estado, origen, inscripcion = null) => {
    const ini = a(n, hora);
    const fin = mas(ini, clase(k)[3]);
    const est = ['confirmed'].includes(estado) && new Date(fin) < new Date() ? 'completed' : estado;
    const alumno = ALUMNOS[al];
    turnos.push({ workspace_id: ws, contact_id: ID(alumno.k), contact_name_snapshot: alumno.nombre, contact_phone_snapshot: alumno.tel, service_id: ID(k), staff_member_id: null, start_at: ini, end_at: fin, status: est, source: origen, token: token(), inscripcion_id: inscripcion, inscripcion_inicio: inscripcion ? ini : null, created_at: mas(ini, -60 * 24 * 3), visto_at: new Date().toISOString() });
  };
  for (let n = -35; n <= 10; n++) {
    const dow = diaSemana(n);
    for (const [k, , , , , cupo, fijos] of CLASES) {
      for (const hora of fijos?.[dow] ?? []) {
        const inscriptos = fijosDe(k, dow, hora);
        // Los fijos: en lo que ya pasó, su asistencia (vino o faltó); lo que viene ya cuenta como su lugar
        if (n < 0 || (n === 0 && new Date(mas(a(0, hora), clase(k)[3])) < new Date()))
          for (const f of inscriptos) turno(n, hora, k, f[0], r() < 0.08 ? 'no_show' : 'completed', 'manual', ID(600 + f[0]));
        // Hoy, el reformer de las 19 (o el último del día) se llena
        const ultima = n === 0 && k === R && hora === fijos[dow].at(-1);
        const libres = cupo - inscriptos.length;
        const cuantos = ultima ? libres : Math.max(0, Math.min(libres, Math.round(libres * (n > 0 ? 0.2 + r() * 0.3 : 0.3 + r() * 0.6))));
        // Distintos en cada clase: se mezclan y se toman los primeros
        const mezcla = [...sueltos].sort(() => r() - 0.5);
        for (let i = 0; i < Math.min(cuantos, mezcla.length); i++) {
          const al = mezcla[i];
          const estado = n < 0 ? (r() < 0.07 ? 'no_show' : r() < 0.05 ? 'cancelled' : 'completed') : 'confirmed';
          turno(n, hora, k, al, estado, r() < 0.55 ? 'web' : r() < 0.6 ? 'whatsapp' : 'manual');
        }
      }
    }
  }
  // Clases particulares: una hoy y una mañana (la de mañana, para confirmar)
  const p1 = a(0, '13:30');
  const p2 = a(1, '14:00');
  turnos.push({ workspace_id: ws, contact_id: ID(ALUMNOS[33].k), contact_name_snapshot: ALUMNOS[33].nombre, contact_phone_snapshot: ALUMNOS[33].tel, service_id: ID(303), staff_member_id: ID(200), start_at: p1, end_at: mas(p1, 60), status: new Date(mas(p1, 60)) < new Date() ? 'completed' : 'confirmed', source: 'manual', token: token(), inscripcion_id: null, inscripcion_inicio: null, created_at: haceDias(4), visto_at: new Date().toISOString() });
  turnos.push({ workspace_id: ws, contact_id: ID(ALUMNOS[34].k), contact_name_snapshot: ALUMNOS[34].nombre, contact_phone_snapshot: ALUMNOS[34].tel, service_id: ID(303), staff_member_id: ID(201), start_at: p2, end_at: mas(p2, 60), status: 'pending_confirmation', source: 'whatsapp', token: token(), inscripcion_id: null, inscripcion_inicio: null, created_at: hace(90), visto_at: null });
  return turnos;
}

const CHARLAS = [
  [20, 'whatsapp', null, [
    [240, 'in', 'Hola! Nunca hice pilates, ¿puedo arrancar igual? Tengo una contractura en la espalda'],
    [239, 'bot', '¡Hola Lorena! Sí, no hace falta experiencia: los grupos de reformer son de hasta 6 personas y la profe adapta los ejercicios. Contale lo de la contractura al llegar. La primera clase es de prueba, a mitad de precio. ¿Qué día te queda bien?'],
    [230, 'in', 'Mañana a la tarde?'],
    [229, 'bot', 'Mañana a la tarde hay reformer a las 18:30 (quedan 2 lugares) y a las 19:30 (quedan 3). ¿Te anoto en alguna?'],
    [225, 'in', 'A las 18:30!'],
    [224, 'bot', '¡Listo, Lorena! Quedaste anotada mañana a las 18:30 en Pilates reformer, en Sarmiento 1020. Traé medias antideslizantes y agua. ¡Te esperamos!'],
  ]],
  [9, 'instagram', ROMI, [
    [26 * 60, 'in', 'Hola! ¿Cuánto sale el plan de 3 veces por semana?'],
    [26 * 60 - 1, 'bot', '¡Hola Ailén! El plan de 3 veces por semana de reformer sale $ 75.000 por mes, con tu lugar fijo en los mismos días y horarios. ¿Querés que te pase los horarios con lugar?'],
    [25 * 60, 'in', 'Ya estoy con el de 3! Quería saber si puedo pagar con tarjeta este mes'],
    [24 * 60, ROMI, 'Hola Ailén, soy Romi. ¡Sí! Pasá por recepción o te mando el link de pago, como prefieras 😊'],
  ]],
  [1, 'whatsapp', null, [
    [75, 'in', 'Buen día! Hoy no llego a la de las 19, ¿la puedo recuperar?'],
    [74, 'bot', '¡Hola Pablo! Sí: avisaste a tiempo, así que liberé tu lugar de hoy. Para recuperarla tenés lugar el miércoles a las 18:00 o el jueves a las 19:30. ¿Cuál te sirve?'],
  ]],
  [24, 'instagram', null, [
    [9, 'in', 'Hola! ¿Hacen clases los sábados?'],
  ]],
  [0, 'whatsapp', SOFI, [
    [3 * 24 * 60, 'in', 'Sofi, este mes no voy a poder ir, me operan de la rodilla 😕'],
    [3 * 24 * 60 - 30, SOFI, '¡Ay Julia! Que salga todo bien. Cuando te den el alta, volvé y armamos una rutina suave. Te guardo el horario de los lunes.'],
  ]],
];

export function filas(ws, { cuentas }) {
  const services = CLASES.map(([k, name, slug, dur, price, cupo, horarios_fijos, description], i) => ({ id: ID(k), workspace_id: ws, name, slug, duration_minutes: dur, price, currency: 'ARS', description, active: true, reserva_online: true, display_order: i, cupo, horarios_fijos }));
  const staff_members = PROFES.map(([k, name, color, descripcion, miembro], i) => ({ id: ID(k), workspace_id: ws, name, color, descripcion, working_hours: {}, active: true, display_order: i, team_member_id: miembro ? ID(miembro) : null }));
  const contacts = ALUMNOS.map((c, i) => ({ id: ID(c.k), workspace_id: ws, name: c.nombre, phone: c.tel, email: null, source: c.ig ? 'instagram' : i % 3 ? 'whatsapp' : 'landing', ciudad: 'Tandil', module_key: 'appointments', instagram: c.ig, custom_fields: c.ig ? { instagram_psid: c.ig } : {}, created_at: haceDias(Math.max(2, 200 - i * 4)) }));
  const inscripciones_fijas = FIJOS.map(([al, p, , estado = 'activa'], i) => ({ id: ID(600 + al), workspace_id: ws, contact_id: ID(ALUMNOS[al].k), contact_name_snapshot: ALUMNOS[al].nombre, contact_phone_snapshot: ALUMNOS[al].tel, plan: plan(p), estado, desde: a(estado === 'activa' ? -60 - i * 5 : 2, '00:00').slice(0, 10), origen: estado === 'activa' ? 'manual' : 'web', visto_at: estado === 'activa' ? new Date().toISOString() : null, created_at: estado === 'activa' ? haceDias(60 + i * 5) : hace(60 * (i - 17)) }));
  const inscripciones_fijas_horarios = FIJOS.flatMap(([al, , horarios]) => horarios.map(([k, dia, hora]) => ({ workspace_id: ws, inscripcion_id: ID(600 + al), service_id: ID(k), dia, hora })));
  const appointments = sesiones(ws);
  const t = (k, title, dia, hora, priority, quien, al = null) => ({ id: ID(k), workspace_id: ws, title, due_date: a(dia, hora), status: 'pendiente', priority, assigned_to: quien, created_by: quien, contact_id: al === null ? null : ID(ALUMNOS[al].k), created_at: haceDias(Math.max(1, 2 - dia)) });
  const tasks = [
    t(800, 'Cobrarle a Pablo el plan de octubre', -2, '10:00', 'alta', ROMI, 1),
    t(801, 'Escribirle a Julia para ver cómo sigue de la rodilla', 3, '12:00', 'media', SOFI, 0),
    t(802, 'Aprobar las dos inscripciones nuevas', 0, '12:00', 'alta', ROMI),
    t(803, 'Revisar los resortes del reformer 4', 1, '09:00', 'media', SOFI),
  ];
  const mensajes = CHARLAS.flatMap(([al, canal, , msgs], i) => {
    const c = ALUMNOS[al];
    return mensajesDeCharla({ n: N, ws, cuenta: cuentas[canal], ref: canal === 'instagram' ? `ig:${c.ig}` : c.tel, contactoId: ID(c.k), perfil: c.nombre, mensajes: msgs, base: 2000 + i * 20 });
  });
  const asignaciones = CHARLAS.filter((c) => c[2]).map(([al, canal, quien]) => ({ ref: canal === 'instagram' ? `ig:${ALUMNOS[al].ig}` : ALUMNOS[al].tel, cuenta: cuentas[canal].clave, quien }));
  const fidelidad_tarjetas = [[1, 9], [3, 10], [6, 4], [9, 7], [12, 2]].map(([al, saldo]) => ({ workspace_id: ws, contact_id: ID(ALUMNOS[al].k), token: randomBytes(16).toString('hex'), saldo, ganado: saldo, canjes: 0, ultima_visita_at: haceDias(1 + al) }));
  const notificaciones = [
    { workspace_id: ws, tipo: 'turno', titulo: `Inscripción para aprobar: ${ALUMNOS[30].nombre}`, cuerpo: 'Plan 2 veces por semana · martes y jueves 18:30', link: '/crm/turnos', created_at: hace(40) },
    { workspace_id: ws, tipo: 'turno', titulo: `Clase particular para confirmar: ${ALUMNOS[34].nombre}`, cuerpo: 'Mañana 14:00 con Tomás', link: '/crm/turnos', created_at: hace(90) },
  ];
  return { tablas: { services, staff_members, contacts, inscripciones_fijas, inscripciones_fijas_horarios, appointments, tasks, mensajes, fidelidad_tarjetas, notificaciones }, asignaciones };
}
