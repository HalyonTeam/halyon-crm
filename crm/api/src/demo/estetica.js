// Demo de turnos para mostrar a clientes: "Ámbar Estética", de Tandil
// (inventada). Tres profesionales, siete servicios, la agenda de hoy llena con
// huecos, seis semanas de historial (para Reportes y "Para recuperar"),
// charlas por WhatsApp e Instagram que ya atendió el agente (algunas sacaron
// turno solas), tarjetas de fidelidad, tareas y avisos.
import { randomBytes } from 'node:crypto';
import { a, azar, diaSemana, haceDias, hace, idDemo, mas, mensajesDeCharla } from './comun.js';

export const N = 11;
const ID = (k) => idDemo(N, k);
const token = () => randomBytes(12).toString('base64url');

export const EMPRESA = {
  clave: 'estetica',
  n: N,
  nombre: 'Ámbar Estética',
  slug: 'ambar-estetica',
  plantillas: ['turnos'],
  color: '#B7792B',
  logo: 'ambar.jpg',
  rubro: 'Turnos (estética)',
};

/** El equipo: [k, nombre, mail, rol, qué muestra en el demo]. */
export const EQUIPO = [
  [1, 'Carolina Ferro', 'duena@ambar.demo.example.com', 'owner', 'Dueña: la agenda de todas, la plata y Reportes'],
  [2, 'Agustina Lema', 'recepcion@ambar.demo.example.com', 'admin', 'Recepción: agenda, charlas y clientas'],
  [3, 'Belén Ortiz', 'belen@ambar.demo.example.com', 'operador', 'Profesional: solo su agenda y sus clientas'],
];
const CARO = ID(1);
const AGUS = ID(2);

const MANANA_TARDE = [['09:00', '13:00'], ['15:00', '20:00']];
const SABADO = [['09:00', '14:00']];

export function config() {
  return {
    turnos: {
      tipo: 'servicios',
      horarios: { 0: [], 1: MANANA_TARDE, 2: MANANA_TARDE, 3: MANANA_TARDE, 4: MANANA_TARDE, 5: MANANA_TARDE, 6: SABADO },
      intervalo: 30,
      anticipacion_horas: 2,
      dias_adelante: 30,
      confirmacion: 'auto',
      recordatorio: true,
      mensaje: 'Si no podés venir, cancelalo desde tu link así otra persona aprovecha el horario. ¡Gracias!',
      // Qué hace cada profesional (Configuración → Turnos → Quiénes atienden)
      servicios_de: Object.fromEntries(PROFESIONALES.map(([k, clave]) => [ID(k), SERVICIOS.filter((sv) => sv[6].includes(clave)).map((sv) => ID(sv[0]))])),
    },
    fidelidad: { activa: true, tipo: 'sellos', meta: 8, premio: 'Una manicura semipermanente de regalo' },
    negocio: { descripcion: 'Estética facial y corporal, uñas, pestañas y masajes en el centro de Tandil.', ciudad: 'Tandil' },
    pagina: {
      bienvenida: 'Elegí el servicio, el día y la hora. Te confirmamos al instante.',
      direccion: 'Mitre 455, Tandil',
      whatsapp: '+54 9 249 400-0200',
      instagram: 'ambar.estetica',
      mostrar_precios: true,
      mostrar_horarios: true,
    },
  };
}

/** Lo que el agente sabe del negocio (se suma a sus instrucciones). */
export const INFO = `Lo que tenés que saber de Ámbar Estética:
- Estamos en Mitre 455, Tandil. Atendemos de lunes a viernes de 9 a 13 y de 15 a 20, y los sábados de 9 a 14.
- Profesionales: Belén (cosmetología: limpiezas faciales y dermaplaning), Mica (uñas, pestañas y cejas) y Laura (masajes y depilación láser).
- Formas de pago: efectivo, transferencia y tarjeta de débito o crédito (en 3 cuotas sin interés desde $ 30.000).
- Para cancelar o cambiar un turno, desde el link del turno hasta 2 horas antes.
- Depilación láser: la primera vez hacemos una consulta sin cargo. Atendemos también a hombres.
- Gift cards: se compran en el local o por transferencia; las mandamos por WhatsApp con el nombre de quien la recibe.
- Tarjeta de fidelidad: cada 8 turnos, una manicura semipermanente de regalo.`;

// [k, nombre, slug, minutos, precio, descripción, quiénes lo hacen]
const SERVICIOS = [
  [300, 'Limpieza facial profunda', 'limpieza-facial', 60, 22000, 'Con extracción, peeling suave e hidratación.', ['belen']],
  [301, 'Dermaplaning', 'dermaplaning', 45, 19000, 'Exfoliación con bisturí que deja la piel lisa y luminosa.', ['belen']],
  [302, 'Manicura semipermanente', 'manicura-semipermanente', 60, 14000, 'Limado, cutículas y esmaltado semipermanente.', ['mica']],
  [303, 'Esculpidas en gel', 'esculpidas-gel', 90, 21000, 'Uñas esculpidas con diseño simple incluido.', ['mica']],
  [304, 'Lifting de pestañas', 'lifting-pestanas', 60, 18000, 'Con tinte y nutrición. Dura de 6 a 8 semanas.', ['mica']],
  [305, 'Masaje descontracturante', 'masaje-descontracturante', 60, 20000, 'Espalda, cuello y hombros, con aceites tibios.', ['laura']],
  [306, 'Depilación láser zona chica', 'depilacion-laser', 30, 12000, 'Axilas, bozo o cavado. Primera consulta sin cargo.', ['laura']],
];
// [k, nombre, color, rol, persona del equipo]
const PROFESIONALES = [
  [200, 'belen', 'Belén', '#B7792B', 'Cosmetóloga', 3],
  [201, 'mica', 'Mica', '#0E8A5F', 'Uñas y pestañas', null],
  [202, 'laura', 'Laura', '#0369A1', 'Masajes y depilación', null],
];
const PROF = Object.fromEntries(PROFESIONALES.map(([k, clave]) => [clave, ID(k)]));
const serv = (k) => SERVICIOS.find((s) => s[0] === k);

// ── Las clientas ────────────────────────────────────────────────────────────
const NOMBRES = ['Florencia Díaz', 'Valentina Ríos', 'Julieta Moreno', 'Martina Acosta', 'Camila Sosa', 'Agustina Pereyra', 'Rocío Giménez', 'Paula Benítez', 'Sol Medina', 'Carolina Ruiz', 'Milagros Herrera', 'Brenda López', 'Micaela Romero', 'Antonella Vega', 'Daniela Quiroga', 'Ignacio Paz', 'Victoria Luna', 'Natalia Correa', 'Josefina Ortiz', 'Candela Suárez'];
const MAS_N = ['Abril', 'Delfina', 'Emilia', 'Guadalupe', 'Jazmín', 'Lara', 'Magalí', 'Noelia', 'Pilar', 'Renata', 'Trinidad', 'Ximena', 'Lucas', 'Juana', 'Mora', 'Bianca'];
const MAS_A = ['Álvarez', 'Bianchi', 'Cabrera', 'Escobar', 'Figueroa', 'Godoy', 'Juárez', 'Ledesma', 'Maidana', 'Navarro', 'Ojeda', 'Rivero', 'Toledo'];
for (let i = 0; i < 46; i++) {
  const n = `${MAS_N[(i * 7) % MAS_N.length]} ${MAS_A[(i * 5 + Math.floor(i / 13)) % MAS_A.length]}`;
  if (!NOMBRES.includes(n)) NOMBRES.push(n);
}
const tel = (i) => `+54924940${String(30000 + i * 173).slice(-5)}`;
const CLIENTAS = NOMBRES.map((nombre, i) => ({ k: 500 + i, nombre, tel: tel(i), ig: null }));
const IG = { 1: 'valen.rios.ok', 4: 'cami.sosa', 9: 'caroruiz_tdl' };
for (const [i, u] of Object.entries(IG)) CLIENTAS[i].ig = u;
// Las que venían seguido y hace más de un mes que no vienen ("Para recuperar")
const ANTIGUAS = [17, 18, 19];

// ── Los turnos ──────────────────────────────────────────────────────────────
// A mano (hoy y el que sacó el agente para mañana): [día, hora, clienta, servicio, profesional, estado, origen, nota]
const FIJOS = [
  [1, '10:00', 0, 300, 'belen', 'confirmed', 'whatsapp', 'Lo sacó el agente por WhatsApp'],
  [0, '09:00', 16, 300, 'belen', 'confirmed', 'web'],
  [0, '09:30', 2, 302, 'mica', 'confirmed', 'manual', 'Quiere probar un color nude'],
  [0, '10:00', 5, 305, 'laura', 'confirmed', 'whatsapp'],
  [0, '10:30', 12, 304, 'mica', 'confirmed', 'web'],
  [0, '11:00', 10, 301, 'belen', 'pending_confirmation', 'whatsapp'],
  [0, '11:30', 15, 306, 'laura', 'confirmed', 'web'],
  [0, '15:00', 7, 300, 'belen', 'confirmed', 'web'],
  [0, '15:30', 13, 303, 'mica', 'confirmed', 'web'],
  [0, '16:00', 3, 305, 'laura', 'confirmed', 'manual'],
  [0, '17:00', 11, 302, 'mica', 'pending_confirmation', 'web'],
  [0, '17:30', 6, 301, 'belen', 'confirmed', 'instagram', 'Trae foto de referencia'],
  [0, '18:30', 1, 302, 'mica', 'cancelled', 'web'],
];
const TRABAJA = { belen: [1, 2, 3, 4, 5, 6], mica: [1, 2, 3, 4, 5, 6], laura: [2, 3, 4, 5, 6] };
const SERVICIOS_DE = Object.fromEntries(Object.keys(TRABAJA).map((p) => [p, SERVICIOS.filter((s) => s[6].includes(p)).map((s) => s[0])]));

function turnos(ws) {
  const r = azar(20261005);
  const elegir = (xs) => xs[Math.floor(r() * xs.length)];
  // Las que vuelven aparecen más seguido
  const quienes = CLIENTAS.map((_, i) => i).filter((i) => !ANTIGUAS.includes(i)).flatMap((i) => (i < 16 ? [i, i] : [i]));
  const filas = [];
  const fila = (n, hora, c, s, p, estado, origen, nota = null) => {
    const sv = serv(s);
    const ini = a(n, hora);
    const fin = mas(ini, sv[3]);
    // Lo de hoy que ya terminó queda como "vino"
    const est = ['confirmed', 'pending_confirmation'].includes(estado) && new Date(fin) < new Date() ? 'completed' : estado;
    const cl = CLIENTAS[c];
    filas.push({ workspace_id: ws, contact_id: ID(cl.k), contact_name_snapshot: cl.nombre, contact_phone_snapshot: cl.tel, service_id: ID(s), staff_member_id: PROF[p], start_at: ini, end_at: fin, status: est, source: origen, notes: nota, token: token(), cancellation_reason: est === 'cancelled' ? 'Lo canceló la clienta' : null, created_at: mas(ini, -60 * 24 * (1 + Math.floor(r() * 8))), visto_at: new Date().toISOString() });
  };
  for (const [n, hora, c, s, p, estado, origen, nota] of FIJOS) fila(n, hora, c, s, p, estado, origen, nota);
  const minutos = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
  const fijo = FIJOS.map(([n, hora, , s, p]) => ({ n, p, ini: minutos(hora), fin: minutos(hora) + serv(s)[3] }));
  for (let n = -42; n <= 10; n++) {
    if (n === 0) continue;
    const dow = diaSemana(n);
    if (dow === 0) continue;
    const futuro = n > 0;
    for (const p of Object.keys(TRABAJA)) {
      if (!TRABAJA[p].includes(dow)) continue;
      let min = 9 * 60 + (r() < 0.5 ? 0 : 30);
      const cierre = dow === 6 ? 14 * 60 : 20 * 60;
      while (min < cierre - 30) {
        if (dow !== 6 && min >= 13 * 60 && min < 15 * 60) min = 15 * 60;
        // Más adelante, la agenda está menos llena (todavía no reservaron)
        if (r() < (futuro ? 0.35 + n * 0.06 : 0.3)) {
          min += 30;
          continue;
        }
        const s = elegir(SERVICIOS_DE[p]);
        const dur = serv(s)[3];
        const pisa = fijo.some((f) => f.n === n && f.p === p && min < f.fin && min + dur > f.ini);
        if (pisa || min + dur > cierre || (dow !== 6 && min < 13 * 60 && min + dur > 13 * 60)) {
          min += 30;
          continue;
        }
        const x = r();
        const estado = futuro ? 'confirmed' : x < 0.06 ? 'no_show' : x < 0.13 ? 'cancelled' : 'completed';
        const y = r();
        const origen = y < 0.5 ? 'web' : y < 0.75 ? 'whatsapp' : y < 0.85 ? 'instagram' : 'manual';
        fila(n, `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`, elegir(quienes), s, p, estado, origen);
        min += Math.ceil(dur / 30) * 30;
      }
    }
  }
  // Las antiguas: venían cada 3 o 4 semanas y hace más de un mes que no
  ANTIGUAS.forEach((c, i) => [-110, -85, -62, -40 - i * 3].forEach((n) => (diaSemana(n) === 0 ? null : fila(n, '12:00', c, [300, 302, 305][i], ['belen', 'mica', 'laura'][i], 'completed', 'web'))));
  return filas;
}

// ── Charlas: lo que ya atendió el agente (y el equipo) ─────────────────────
const CHARLAS = [
  [0, 'whatsapp', null, [
    [190, 'in', 'Hola! ¿Tienen turno para limpieza facial esta semana?'],
    [189, 'bot', '¡Hola Florencia! Sí 😊 La limpieza facial profunda dura una hora y sale $ 22.000. Con Belén tengo mañana a las 10 o a las 16:30, y el jueves a las 11. ¿Cuál te queda mejor?'],
    [180, 'in', 'Mañana a las 10 me viene perfecto'],
    [179, 'bot', 'Listo, Florencia: te agendé mañana a las 10:00 la limpieza facial profunda con Belén, en Mitre 455. Te llega el link para cancelar o cambiar si te surge algo. ¡Te esperamos!'],
    [175, 'in', 'Genial!! Gracias'],
  ]],
  [4, 'instagram', null, [
    [95, 'in', 'Hola! cuánto sale el lifting de pestañas?'],
    [94, 'bot', '¡Hola Camila! El lifting de pestañas sale $ 18.000, incluye tinte y nutrición y te dura de 6 a 8 semanas. Si querés, te paso los horarios libres o podés elegirlo vos acá: https://ambar-estetica.example.com'],
    [60, 'in', '¿Y si lo combino con diseño de cejas?'],
  ]],
  [3, 'whatsapp', AGUS, [
    [3 * 60 + 5, 'in', 'Hola, ¿puedo pasar el masaje del lunes al miércoles? Me surgió algo en el trabajo'],
    [3 * 60 + 4, 'bot', '¡Hola Martina! Te paso con alguien del equipo para moverlo, ya les avisé.'],
    [2 * 60 + 50, AGUS, 'Hola Marti, soy Agus. Te lo pasé al miércoles a las 16 con Laura, ¿te sirve?'],
    [2 * 60 + 40, 'in', 'Perfecto, gracias!!'],
  ]],
  [15, 'whatsapp', null, [
    [14, 'in', 'Buenas, ¿la depilación láser la hacen también para hombres? Sería espalda'],
  ]],
  [9, 'instagram', CARO, [
    [30 * 60, 'in', 'Hola! Quiero regalarle a mi mamá algo para su cumple, ¿tienen gift cards?'],
    [30 * 60 - 1, 'bot', '¡Hola Carolina! Sí, tenemos gift cards del monto que quieras o de un servicio puntual (por ejemplo, un masaje descontracturante, $ 20.000). La mandamos por WhatsApp con su nombre. ¿Para qué servicio la pensás?'],
    [29 * 60, 'in', 'El masaje! A nombre de Silvia'],
    [28 * 60, CARO, '¡Qué lindo regalo! Te paso los datos para la transferencia y apenas la vemos te mando la gift card a nombre de Silvia 💛'],
  ]],
  [5, 'whatsapp', null, [
    [50, 'in', 'Hola, ¿a qué hora era mi turno de hoy?'],
    [49, 'bot', '¡Hola Agustina! Tu turno es hoy a las 10:00: masaje descontracturante con Laura, en Mitre 455. Si no podés venir, cancelalo desde tu link así otra persona aprovecha el horario.'],
    [47, 'in', 'Genial gracias'],
  ]],
];

/** Todo lo que va a la base, ya armado. */
export function filas(ws, { cuentas }) {
  const services = SERVICIOS.map(([k, name, slug, dur, price, description], i) => ({ id: ID(k), workspace_id: ws, name, slug, duration_minutes: dur, price, currency: 'ARS', description, active: true, reserva_online: true, display_order: i }));
  const staff_members = PROFESIONALES.map(([k, , name, color, descripcion, miembro], i) => ({ id: ID(k), workspace_id: ws, name, color, descripcion, working_hours: {}, active: true, display_order: i, team_member_id: miembro ? ID(miembro) : null }));
  const contacts = CLIENTAS.map((c, i) => ({ id: ID(c.k), workspace_id: ws, name: c.nombre, phone: c.tel, email: null, source: c.ig ? 'instagram' : i % 3 ? 'whatsapp' : 'otro', ciudad: 'Tandil', module_key: 'appointments', instagram: c.ig, custom_fields: c.ig ? { instagram_psid: c.ig } : {}, created_at: haceDias(Math.max(2, 140 - i * 2)) }));
  const appointments = turnos(ws);
  const t = (k, title, dia, hora, priority, quien, contacto = null) => ({ id: ID(k), workspace_id: ws, title, due_date: a(dia, hora), status: 'pendiente', priority, assigned_to: quien, created_by: quien, contact_id: contacto === null ? null : ID(CLIENTAS[contacto].k), created_at: haceDias(Math.max(1, 2 - dia)) });
  const tasks = [
    t(800, 'Pedir esmaltes semipermanentes al proveedor', -2, '10:00', 'alta', CARO),
    t(801, 'Escribirle a Josefina, que hace un mes que no viene', -1, '12:00', 'media', AGUS, 18),
    t(802, 'Mandarle a Carolina Ruiz la gift card para su mamá', 0, '12:00', 'alta', CARO, 9),
    t(803, 'Subir a Instagram los trabajos de la semana', 0, '19:00', 'baja', AGUS),
    t(804, 'Revisar el láser con el técnico', 2, '10:00', 'media', CARO),
  ];
  const mensajes = CHARLAS.flatMap(([c, canal, , msgs], i) => {
    const cl = CLIENTAS[c];
    return mensajesDeCharla({ n: N, ws, cuenta: cuentas[canal], ref: canal === 'instagram' ? `ig:${cl.ig}` : cl.tel, contactoId: ID(cl.k), perfil: cl.nombre, mensajes: msgs, base: 2000 + i * 20 });
  });
  const asignaciones = CHARLAS.filter((c) => c[2]).map(([c, canal, quien]) => ({ ref: canal === 'instagram' ? `ig:${CLIENTAS[c].ig}` : CLIENTAS[c].tel, cuenta: cuentas[canal].clave, quien }));
  const fidelidad_tarjetas = [[0, 7], [2, 8], [5, 3], [7, 5], [12, 6], [13, 2]].map(([c, saldo]) => ({ workspace_id: ws, contact_id: ID(CLIENTAS[c].k), token: randomBytes(16).toString('hex'), saldo, ganado: saldo + (c === 2 ? 8 : 0), canjes: c === 2 ? 1 : 0, ultima_visita_at: haceDias(1 + c) }));
  const notificaciones = [
    { workspace_id: ws, tipo: 'turno', titulo: 'Turno para confirmar: Brenda López', cuerpo: 'Manicura semipermanente · hoy 17:00', link: '/crm/turnos', created_at: hace(25) },
    { workspace_id: ws, tipo: 'turno', titulo: 'Turno para confirmar: Milagros Herrera', cuerpo: 'Dermaplaning · hoy 11:00', link: '/crm/turnos', created_at: hace(55) },
    { workspace_id: ws, tipo: 'turno', titulo: 'Valentina Ríos canceló su turno', cuerpo: 'Manicura semipermanente · hoy 18:30. El horario quedó libre.', link: '/crm/turnos', created_at: hace(130) },
  ];
  return { tablas: { services, staff_members, contacts, appointments, tasks, mensajes, fidelidad_tarjetas, notificaciones }, asignaciones };
}
