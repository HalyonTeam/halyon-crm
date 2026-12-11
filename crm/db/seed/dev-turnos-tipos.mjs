// Negocios de ejemplo para los tipos de turnos (Bloque 12, solo desarrollo):
//   - "Casa Yoga": clases con cupo (yoga, pilates, funcional). Se entra con
//     clases@demo.test (Mica).
//   - "La Esquina Bistró": gastronomía, con su salón y sus reservas. Se entra
//     con resto@demo.test (Fede).
//   - A "Estudio Sol" (dev-demo) le prende la tarjeta de fidelidad, con
//     algunas tarjetas y una gift card.
// Datos inventados, con fechas relativas a hoy. Se puede correr las veces que
// haga falta: borra las dos empresas y las arma de nuevo. Con ABRIR_DOMINGO=si
// las dos atienden también los domingos (ver scripts/seed-comun.mjs).
import { randomBytes } from 'node:crypto';
import { a, abreDomingo, charla, conPlan, diaSemana, mas, q, segunLaHora, whatsappDeEjemplo } from '../scripts/seed-comun.mjs';

const YOGA = 'd0000000-0000-4000-8000-000000000003';
const RESTO = 'd0000000-0000-4000-8000-000000000004';
const SOL = 'd0000000-0000-4000-8000-000000000001';
// Dueños (team_members) y cuentas de WhatsApp de ejemplo, con ids fijos
const MICA = 'd0000000-0000-4000-8000-0000000000c3';
const FEDE = 'd0000000-0000-4000-8000-0000000000c4';
const WA_YOGA = 'd0000000-0000-4000-8000-0000000000a3';
const WA_RESTO = 'd0000000-0000-4000-8000-0000000000a4';
const DOMINGO = abreDomingo();

const token = () => randomBytes(12).toString('base64url');
const hex = () => randomBytes(16).toString('hex');

const ALUMNOS = ['Julia Méndez', 'Pablo Arce', 'Carolina Vidal', 'Luciana Rey', 'Matías Funes', 'Gabriela Soto', 'Inés Barreto', 'Hernán Prieto', 'Verónica Salas', 'Ailén Campos', 'Santiago Roldán', 'Marisa Leiva', 'Eugenia Paz', 'Diego Ferrari', 'Romina Ávila', 'Cecilia Nuñez'];
const COMENSALES = ['Familia Aguirre', 'Martín y Sole', 'Laura Pereyra', 'Oficina Gómez', 'Nicolás Bravo', 'Cumple de Vale', 'Andrea Molina', 'Los Rossi', 'Tomás Herrera', 'Paula y Seba', 'Estudio Contable Ruiz', 'Clara Domínguez'];

function borrar(ws) {
  // Las tablas con RESTRICT primero, después la empresa (el resto cae en cascada)
  return [...['appointments', 'reservations', 'tasks', 'projects', 'reuniones', 'mensajes', 'conversaciones', 'leads', 'contacts'].map((t) => `delete from public.${t} where workspace_id = '${ws}';`), `delete from public.workspaces where id = '${ws}';`];
}

function empresa(ws, { nombre, slug, color, dueno, duenoId, uid, mail, config, plan }) {
  return [
    `insert into public.workspaces (id, name, slug, commercial_name, brand_color, primary_module, sales_enabled, appointments_enabled, ai_features_enabled, business_type, plantillas, config)
values ('${ws}', ${q(nombre)}, ${q(slug)}, ${q(nombre)}, ${q(color)}, 'appointments', false, true, true, 'turnos', '{turnos}', ${q(JSON.stringify({ ...config, primer_ingreso: 'hecho' }))}::jsonb);`,
    `insert into public.team_members (id, workspace_id, email, name, role, status, firebase_uid, invited_at, accepted_at)
values ('${duenoId}', '${ws}', ${q(mail)}, ${q(dueno)}, 'owner', 'activo', ${q(uid)}, now(), now());`,
    // Plan del catálogo (antes quedaban sin plan)
    conPlan(ws, plan),
    `insert into public.tenant_modules (workspace_id, module_key, enabled) values ('${ws}', 'appointments', true);`,
    `insert into public.ai_settings (workspace_id, module_key, preferred_provider, provider_chain) values ('${ws}', 'sales', 'openai', '{openai}');`,
  ];
}

// ─── Casa Yoga (clases con cupo) ────────────────────────────────────────────
function casaYoga() {
  const ids = {};
  const id = (k) => (ids[k] ??= crypto.randomUUID());
  const SEMANA = [['07:00', '21:00']];
  const config = {
    turnos: { tipo: 'clases', horarios: { 0: DOMINGO ? [['08:00', '13:00'], ['17:00', '20:00']] : [], 1: SEMANA, 2: SEMANA, 3: SEMANA, 4: SEMANA, 5: SEMANA, 6: [['09:00', '13:00']] }, intervalo: 60, anticipacion_horas: 1, dias_adelante: 14, confirmacion: 'auto', mensaje: 'Traé tu mat si tenés. Si no podés venir, liberá tu lugar desde el link.' },
    fidelidad: { activa: true, tipo: 'sellos', meta: 10, premio: 'Una clase gratis' },
    negocio: { descripcion: 'Estudio de yoga, pilates y entrenamiento funcional.', ciudad: 'Tandil' },
    pagina: { titulo: 'Reservá tu clase', bienvenida: 'Elegí la clase, mirá los lugares que quedan y anotate. Te esperamos.', direccion: 'Pinto 820, Tandil', mostrar_precios: true, mostrar_horarios: true, destacados: ['yoga'] },
  };
  // [clave, nombre, slug, minutos, precio, cupo, días y horas, descripción]
  const CLASES = [
    ['yoga', 'Yoga', 'yoga', 60, 6000, 12, { ...(DOMINGO ? { 0: ['09:00', '18:00'] } : {}), 1: ['08:00', '19:00'], 3: ['08:00', '19:00'], 5: ['08:00', '19:00'] }, 'Hatha y vinyasa, para todos los niveles.'],
    ['pilates', 'Pilates reformer', 'pilates-reformer', 50, 8500, 6, { ...(DOMINGO ? { 0: ['10:30'] } : {}), 2: ['09:00', '18:00'], 4: ['09:00', '18:00'], 6: ['10:00'] }, 'Grupos reducidos, con máquinas.'],
    ['funcional', 'Funcional', 'funcional', 45, 5000, 15, { 1: ['07:00', '20:00'], 2: ['07:00', '20:00'], 3: ['07:00', '20:00'], 4: ['07:00', '20:00'], 5: ['07:00'] }, 'Entrenamiento en circuito.'],
    ['particular', 'Clase particular', 'clase-particular', 60, 15000, null, null, 'Uno a uno, con Mica.'],
  ];
  const filas = [...borrar(YOGA), ...empresa(YOGA, { nombre: 'Casa Yoga', slug: 'casa-yoga', color: '#0E8A5F', dueno: 'Mica', duenoId: MICA, uid: 'dev-clases', mail: 'clases@demo.test', config, plan: 'inicial' })];
  CLASES.forEach(([k, nombre, slug, dur, precio, cupo, fijos, desc], i) =>
    filas.push(`insert into public.services (id, workspace_id, name, slug, duration_minutes, price, currency, description, active, reserva_online, display_order, cupo, horarios_fijos)
values ('${id(k)}', '${YOGA}', ${q(nombre)}, ${q(slug)}, ${dur}, ${precio}, 'ARS', ${q(desc)}, true, true, ${i}, ${cupo ?? 'null'}, ${fijos ? `${q(JSON.stringify(fijos))}::jsonb` : 'null'});`),
  );
  filas.push(`insert into public.staff_members (id, workspace_id, name, color, working_hours, active, display_order) values ('${id('mica')}', '${YOGA}', 'Mica', '#0E8A5F', '{}'::jsonb, true, 0);`);
  const telAlumno = (i) => `+54924946${String(20000 + i * 311).slice(-5)}`;
  ALUMNOS.forEach((nombre, i) =>
    filas.push(`insert into public.contacts (id, workspace_id, name, phone, source, ciudad, created_at) values ('${id(`a${i}`)}', '${YOGA}', ${q(nombre)}, '${telAlumno(i)}', 'otro', 'Tandil', now() - interval '${90 - i} days');`),
  );
  const anotar = (n, hora, clase, alumno, estado = 'confirmed', origen = 'web') => {
    const c = CLASES.find((x) => x[0] === clase);
    const ini = a(n, hora);
    filas.push(`insert into public.appointments (workspace_id, contact_id, contact_name_snapshot, contact_phone_snapshot, service_id, start_at, end_at, status, source, token, created_at)
values ('${YOGA}', '${id(`a${alumno}`)}', ${q(ALUMNOS[alumno])}, ${q(telAlumno(alumno))}, '${id(clase)}', '${ini}', '${mas(ini, c[3])}', '${estado}', '${origen}', '${token()}', '${ini}'::timestamptz - interval '3 days');`);
  };
  // Las clases de las últimas 5 semanas y de los próximos 6 días, con distinta gente en cada una
  let semilla = 7;
  const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = -35; n <= 6; n++) {
    const dow = diaSemana(n);
    for (const [k, , , , , cupo, fijos] of CLASES) {
      for (const hora of fijos?.[dow] ?? []) {
        // Hoy, el último pilates del día está completo
        const llena = n === 0 && k === 'pilates' && hora === fijos[dow].at(-1);
        // Lo de hoy que ya terminó: la mayoría marcada "vino" y algunos sin marcar todavía
        const termino = n === 0 && new Date(mas(a(0, hora), 60)) < new Date();
        const cuantos = llena ? cupo : Math.max(2, Math.round(cupo * (n > 0 ? 0.25 + azar() * 0.35 : 0.45 + azar() * 0.5)));
        const desde = Math.floor(azar() * ALUMNOS.length);
        for (let i = 0; i < Math.min(cuantos, cupo); i++) {
          const alumno = (desde + i * 3) % ALUMNOS.length;
          // Julia (0) viene siempre a yoga los lunes y miércoles a las 19, y hace un mes que no viene
          if (alumno === 0) continue;
          const estado = n < 0 ? (azar() < 0.08 ? 'no_show' : 'completed') : termino ? (azar() < 0.65 ? 'completed' : 'confirmed') : 'confirmed';
          anotar(n, hora, k, alumno, estado, azar() < 0.6 ? 'web' : azar() < 0.5 ? 'whatsapp' : 'manual');
        }
      }
    }
  }
  // Julia: venía todas las semanas y dejó de venir (para "Hace rato que no vienen")
  for (const n of [-63, -56, -49, -42, -35]) if ([1, 3, 5].includes(diaSemana(n))) anotar(n, '19:00', 'yoga', 0, 'completed', 'web');
  for (const n of [-64, -57, -50, -43, -36, -62, -55, -48, -41, -34]) if ([1, 3, 5].includes(diaSemana(n))) anotar(n, '19:00', 'yoga', 0, 'completed', 'web');
  // Una clase particular de hoy y otra por confirmar (mañana)
  const p1 = a(0, '11:30');
  const p2 = a(1, '12:00');
  filas.push(`insert into public.appointments (workspace_id, contact_id, contact_name_snapshot, service_id, staff_member_id, start_at, end_at, status, source, token) values
('${YOGA}', '${id('a5')}', ${q(ALUMNOS[5])}, '${id('particular')}', '${id('mica')}', '${p1}', '${mas(p1, 60)}', '${segunLaHora('confirmed', mas(p1, 60))}', 'manual', '${token()}'),
('${YOGA}', '${id('a12')}', ${q(ALUMNOS[12])}, '${id('particular')}', '${id('mica')}', '${p2}', '${mas(p2, 60)}', 'pending_confirmation', 'whatsapp', '${token()}');`);
  // WhatsApp de ejemplo: tres charlas esperan respuesta
  filas.push(whatsappDeEjemplo(YOGA, { id: WA_YOGA, nombre: 'WhatsApp Casa Yoga', numero: '+54 9 249 400-0003' }));
  const alumno = (i) => ({ tel: telAlumno(i), contacto: id(`a${i}`), perfil: ALUMNOS[i] });
  [
    [12, [[3 * 60, 'in', 'Hola Mica! ¿Mañana a las 12 podés darme una clase particular? Quiero trabajar la espalda']]],
    [7, [[55, 'in', 'Buen día, ¿queda lugar en pilates de las 10:30? 🙏'], [53, 'in', 'Si no, me anoto para el martes']]],
    [10, [[20, 'in', '¿Cuánto sale el plan de 2 veces por semana?']]],
    [3, [[5 * 60, 'in', 'Hoy no llego a yoga de las 9, ¿me pasás a la de las 18?'], [4 * 60 + 40, 'out', '¡Listo Lu! Te pasé a la de las 18. Traé abrigo que a la tarde refresca 🧘‍♀️', 'Mica']]],
    [1, [[26 * 60, 'in', 'Gracias por la clase de hoy, me hizo re bien'], [25 * 60, 'out', '¡Qué lindo leer eso, Pablo! Te espero el miércoles', 'Mica']]],
  ].forEach(([i, msgs], n) => filas.push(charla(YOGA, WA_YOGA, alumno(i), msgs, `seed-yoga-${n}`)));
  filas.push(`insert into public.tasks (workspace_id, title, due_date, status, priority, contact_id, assigned_to, created_at) values
('${YOGA}', 'Cobrarle a Pablo Arce el plan del mes', ${q(a(-3, '10:00'))}, 'pendiente', 'alta', '${id('a1')}', '${MICA}', now() - interval '6 days'),
('${YOGA}', 'Escribirle a Julia, que hace un mes que no viene', ${q(a(-1, '12:00'))}, 'pendiente', 'media', '${id('a0')}', '${MICA}', now() - interval '3 days'),
('${YOGA}', 'Publicar los horarios de octubre en Instagram', ${q(a(0, '18:00'))}, 'pendiente', 'media', null, '${MICA}', now() - interval '2 days'),
('${YOGA}', 'Pedir dos mats nuevos', ${q(a(3, '10:00'))}, 'pendiente', 'baja', null, '${MICA}', now() - interval '1 day');`);
  // Tarjetas de fidelidad
  [[1, 9], [2, 10], [3, 4], [4, 7], [6, 2]].forEach(([alumno, saldo]) =>
    filas.push(`insert into public.fidelidad_tarjetas (workspace_id, contact_id, token, saldo, ganado, canjes, ultima_visita_at) values ('${YOGA}', '${id(`a${alumno}`)}', '${hex()}', ${saldo}, ${saldo + (alumno === 2 ? 10 : 0)}, ${alumno === 2 ? 1 : 0}, now() - interval '${alumno} days');`),
  );
  return filas;
}

// ─── La Esquina Bistró (gastronomía) ────────────────────────────────────────
function laEsquina() {
  const ids = {};
  const id = (k) => (ids[k] ??= crypto.randomUUID());
  const DIA = [['12:00', '15:30'], ['20:00', '23:30']];
  const config = {
    turnos: { tipo: 'gastronomia', duracion_reserva: 120, horarios: { 0: DOMINGO ? DIA : [['12:00', '16:00']], 1: [], 2: DIA, 3: DIA, 4: DIA, 5: DIA, 6: DIA }, intervalo: 30, anticipacion_horas: 1, dias_adelante: 30, confirmacion: 'auto', mensaje: 'Guardamos la mesa 15 minutos. Si se demoran, avisanos.' },
    fidelidad: { activa: true, tipo: 'sellos', meta: 6, premio: 'Un postre para compartir' },
    negocio: { descripcion: 'Bistró de cocina de estación, con vereda y patio.', ciudad: 'Tandil' },
    pagina: { titulo: 'Reservá tu mesa', bienvenida: 'Cocina de estación, vinos de la zona y una vereda que en primavera se llena. Reservá y te esperamos.', direccion: 'Alem y 9 de Julio, Tandil', mostrar_precios: false, mostrar_horarios: true, destacados: [] },
  };
  // [clave, nombre, capacidad, zona, nota]
  const MESAS = [
    ['m1', 'Mesa 1', 2, 'Salón', 'Junto a la ventana'],
    ['m2', 'Mesa 2', 2, 'Salón', null],
    ['m3', 'Mesa 3', 4, 'Salón', null],
    ['m4', 'Mesa 4', 4, 'Salón', null],
    ['m5', 'Mesa 5', 6, 'Salón', 'Redonda'],
    ['m6', 'Mesa 6', 2, 'Vereda', null],
    ['m7', 'Mesa 7', 4, 'Vereda', null],
    ['m8', 'Mesa 8', 8, 'Patio', 'Para grupos'],
    ['b1', 'Barra 1', 2, 'Barra', null],
    ['b2', 'Barra 2', 2, 'Barra', null],
  ];
  const filas = [...borrar(RESTO), ...empresa(RESTO, { nombre: 'La Esquina Bistró', slug: 'la-esquina', color: '#8A4B1F', dueno: 'Fede', duenoId: FEDE, uid: 'dev-resto', mail: 'resto@demo.test', config, plan: 'negocio' })];
  MESAS.forEach(([k, nombre, cap, zona, nota], i) =>
    filas.push(`insert into public.resources (id, workspace_id, name, type, capacity, description, active, display_order, metadata) values ('${id(k)}', '${RESTO}', ${q(nombre)}, 'mesa', ${cap}, ${q(nota)}, true, ${i}, ${q(JSON.stringify({ zona }))}::jsonb);`),
  );
  COMENSALES.forEach((nombre, i) =>
    filas.push(`insert into public.contacts (id, workspace_id, name, phone, source, ciudad, created_at) values ('${id(`c${i}`)}', '${RESTO}', ${q(nombre)}, '+54924947${String(30000 + i * 419).slice(-5)}', 'otro', 'Tandil', now() - interval '${80 - i * 2} days');`),
  );
  const telComensal = (i) => `+54924947${String(30000 + i * 419).slice(-5)}`;
  const reservar = (n, hora, mesa, comensal, personas, estado = 'confirmed', origen = 'web', nota = null) => {
    const ini = a(n, hora);
    filas.push(`insert into public.reservations (workspace_id, resource_id, contact_id, contact_name, contact_phone, guests, start_at, end_at, status, source, notes, token, created_at)
values ('${RESTO}', '${id(mesa)}', '${id(`c${comensal}`)}', ${q(COMENSALES[comensal])}, '${telComensal(comensal)}', ${personas}, '${ini}', '${mas(ini, 120)}', '${n === 0 ? segunLaHora(estado, mas(ini, 120)) : estado}', '${origen}', ${q(nota)}, '${token()}', '${ini}'::timestamptz - interval '2 days');`);
  };
  // Hoy, según el día: el lunes no abre (va mañana); el domingo, solo al mediodía (salvo ABRIR_DOMINGO)
  const abre = (n) => ![1].includes(diaSemana(n));
  const hoy = abre(0) ? 0 : 1;
  const cena = diaSemana(hoy) !== 0 || DOMINGO;
  // Almuerzo: el pico a las 13:30 (7 de 10 mesas) y una reserva para confirmar
  reservar(hoy, '12:30', 'm5', 0, 6, 'confirmed', 'web', 'Traen torta');
  reservar(hoy, '12:30', 'm2', 11, 2, 'confirmed', 'manual');
  reservar(hoy, '13:00', 'm3', 3, 4, 'confirmed', 'whatsapp', 'Almuerzo de trabajo');
  reservar(hoy, '13:00', 'm1', 6, 2, 'confirmed', 'web');
  reservar(hoy, '13:30', 'm7', 9, 4, 'requested', 'web', 'Afuera si se puede');
  reservar(hoy, '13:30', 'm4', 4, 3, 'confirmed', 'web');
  reservar(hoy, '13:30', 'b1', 8, 2, 'confirmed', 'whatsapp');
  if (cena) {
    reservar(hoy, '20:30', 'm2', 10, 2, 'confirmed', 'web');
    reservar(hoy, '21:00', 'm1', 1, 2, 'confirmed', 'whatsapp');
    reservar(hoy, '21:00', 'm4', 7, 4, 'confirmed', 'web');
    reservar(hoy, '21:00', 'm8', 5, 8, 'confirmed', 'manual', 'Cumpleaños: traen torta');
  }
  // Los próximos días, todo confirmado y sin repetir gente el mismo día (antes
  // "Paula y Seba" quedaban con dos mesas a la misma hora). Sin Martín y Sole
  // (1: vienen los jueves) ni Laura (2: hace dos meses que no viene).
  const ROTAN = [0, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let n = hoy + 1; n <= hoy + 6; n++) {
    if (!abre(n) || (diaSemana(n) === 0 && !DOMINGO)) continue;
    const [x, y, z] = [0, 1, 2].map((k) => ROTAN[(n * 3 + k * 4) % ROTAN.length]);
    reservar(n, '21:00', 'm3', x, 4);
    // Los jueves, Martín y Sole en la Mesa 1 (la de la ventana)
    if (diaSemana(n) === 4) reservar(n, '21:00', 'm1', 1, 2, 'confirmed', 'web', 'Como siempre, la mesa de la ventana');
    reservar(n, '21:30', diaSemana(n) === 4 ? 'm2' : 'm1', y, 2);
    if (diaSemana(n) >= 5) reservar(n, '21:00', 'm8', z, 7, 'confirmed', 'whatsapp');
  }
  // Las últimas 5 semanas (para la semana, Hoy y Reportes): almuerzo y cena con
  // gente de la casa, cada mesa una vez por turno. Al azar pero siempre igual.
  let semilla = 11;
  const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
  const PASADO = [[['12:30', '13:00', '13:30'], ['m3', 'm5', 'm2', 'm4', 'm7', 'b1']], [['20:30', '21:00', '21:30'], ['m3', 'm4', 'm8', 'm6', 'm7', 'b2', 'm2']]];
  for (let n = -35; n <= -1; n++) {
    if (!abre(n)) continue;
    const servicios = diaSemana(n) === 0 && !DOMINGO ? PASADO.slice(0, 1) : PASADO;
    for (const [horas, mesas] of servicios) {
      const cuantas = 2 + Math.floor(azar() * (diaSemana(n) >= 5 ? 5 : 3));
      mesas.slice(0, cuantas).forEach((mesa, k) => {
        const x = azar();
        const estado = x < 0.05 ? 'no_show' : x < 0.1 ? 'cancelled' : 'completed';
        const quien = ROTAN[(Math.abs(n) * 5 + k * 3) % ROTAN.length];
        const cap = MESAS.find((m) => m[0] === mesa)[2];
        reservar(n, horas[k % horas.length], mesa, quien, Math.max(2, cap - (azar() < 0.4 ? 1 : 0)), estado, azar() < 0.5 ? 'web' : azar() < 0.6 ? 'whatsapp' : 'manual');
      });
    }
  }
  // "Martín y Sole" (1): vienen todos los jueves a la Mesa 1, a la noche
  const jueves = ((diaSemana(0) - 4 + 7) % 7) || 7;
  for (let k = 0; k < 5; k++) reservar(-(jueves + 7 * k), '21:00', 'm1', 1, 2, 'completed');
  // "Laura Pereyra" (2): venía cada dos semanas y hace dos meses que no viene
  for (const n of [-60, -74, -88, -102]) if (abre(n) && diaSemana(n) !== 0) reservar(n, '21:30', 'm2', 2, 2, 'completed');
    else reservar(n - 2, '21:30', 'm2', 2, 2, 'completed');
  // Tarjetas y gift cards
  [[1, 5], [0, 2], [3, 6], [7, 1]].forEach(([c, saldo]) =>
    filas.push(`insert into public.fidelidad_tarjetas (workspace_id, contact_id, token, saldo, ganado, canjes, ultima_visita_at) values ('${RESTO}', '${id(`c${c}`)}', '${hex()}', ${saldo}, ${saldo}, 0, now() - interval '${c + 1} days');`),
  );
  filas.push(`insert into public.gift_cards (workspace_id, codigo, token, monto, saldo, moneda, de_nombre, para_nombre, mensaje, estado, vence_at) values
('${RESTO}', 'GC-CENA-2X4B', '${hex()}', 60000, 60000, 'ARS', 'Tus compañeros', 'Andrea', '¡Feliz cumple! Una cena por nuestra cuenta.', 'activa', now() + interval '120 days'),
('${RESTO}', 'GC-VINO-7K9M', '${hex()}', 30000, 12000, 'ARS', 'Seba', 'Paula', null, 'activa', now() + interval '60 days');`);
  filas.push(`insert into public.gift_cards (workspace_id, codigo, token, concepto, moneda, de_nombre, para_nombre, estado, usada_at) values ('${RESTO}', 'GC-BRUN-5H3T', '${hex()}', 'Brunch para dos', 'ARS', 'La casa', 'Clara', 'usada', now() - interval '10 days');`);
  // WhatsApp de ejemplo: dos charlas esperan respuesta
  filas.push(whatsappDeEjemplo(RESTO, { id: WA_RESTO, nombre: 'WhatsApp La Esquina', numero: '+54 9 249 400-0004' }));
  const comensal = (i) => ({ tel: telComensal(i), contacto: id(`c${i}`), perfil: COMENSALES[i] });
  [
    [9, [[40, 'in', 'Hola! Reservamos para hoy 13:30, ¿nos pueden dar una mesa afuera?']]],
    [7, [[95, 'in', '¿Se puede ir con perro a la vereda?'], [93, 'in', 'Somos 4 a la noche']]],
    [6, [[3 * 60, 'in', 'Buenas, ¿tienen opciones sin TACC?'], [2 * 60 + 45, 'out', '¡Hola Andrea! Sí, tenemos tres platos y postre sin TACC. Avisanos al llegar así la cocina lo prepara aparte.', 'Fede']]],
    [5, [[28 * 60, 'in', 'Somos 8 para el cumple de Vale, ¿podemos llevar torta?'], [27 * 60, 'out', '¡Claro! Les guardamos la mesa del patio y les cobramos solo el servicio de torta.', 'Fede']]],
  ].forEach(([i, msgs], n) => filas.push(charla(RESTO, WA_RESTO, comensal(i), msgs, `seed-resto-${n}`)));
  filas.push(`insert into public.tasks (workspace_id, title, due_date, status, priority, contact_id, assigned_to, created_at) values
('${RESTO}', 'Actualizar la carta de primavera en la página', ${q(a(-2, '11:00'))}, 'pendiente', 'media', null, '${FEDE}', now() - interval '6 days'),
('${RESTO}', 'Confirmar el pedido de vinos para el martes', ${q(a(0, '17:00'))}, 'pendiente', 'alta', null, '${FEDE}', now() - interval '2 days'),
('${RESTO}', 'Llamar a Laura Pereyra para invitarla a probar la carta nueva', ${q(a(1, '11:00'))}, 'pendiente', 'baja', '${id('c2')}', '${FEDE}', now() - interval '1 day');`);
  return filas;
}

// ─── Estudio Sol: la tarjeta de fidelidad prendida ──────────────────────────
function estudioSol() {
  return [
    `update public.workspaces set config = jsonb_set(coalesce(config, '{}'::jsonb), '{fidelidad}', '{"activa": true, "tipo": "sellos", "meta": 8, "premio": "Un corte y brushing gratis"}'::jsonb) where id = '${SOL}';`,
    `delete from public.fidelidad_tarjetas where workspace_id = '${SOL}';`,
    `delete from public.gift_cards where workspace_id = '${SOL}';`,
    // Una tarjeta para las clientas con más visitas atendidas (hasta 12)
    `insert into public.fidelidad_tarjetas (workspace_id, contact_id, token, saldo, ganado, canjes, ultima_visita_at)
select '${SOL}', v.contact_id, md5(v.contact_id::text || 'tarjeta'), least(v.visitas, 8), v.visitas, 0, v.ultima
from (select contact_id, count(*)::int as visitas, max(start_at) as ultima from public.appointments where workspace_id = '${SOL}' and status = 'completed' and contact_id is not null group by contact_id order by count(*) desc limit 12) v;`,
    `insert into public.gift_cards (workspace_id, codigo, token, monto, saldo, moneda, de_nombre, para_nombre, mensaje, estado, vence_at)
select '${SOL}', 'GC-SOLA-8P2R', '${hex()}', 40000, 40000, 'ARS', 'Tu hermana', 'Julieta', 'Para que te mimes. ¡Te quiero!', 'activa', now() + interval '180 days'
where exists (select 1 from public.workspaces where id = '${SOL}');`,
  ];
}

export default async function ({ sql }) {
  await sql(casaYoga().join('\n'));
  await sql(laEsquina().join('\n'));
  await sql(estudioSol().join('\n'));
  // Bloque 15: lo de ejemplo ya está visto (el contador del menú arranca en cero)
  await sql([YOGA, RESTO].map((ws) => `update public.appointments set visto_at = now() where workspace_id = '${ws}' and visto_at is null; update public.reservations set visto_at = now() where workspace_id = '${ws}' and visto_at is null;`).join('\n'));
}
