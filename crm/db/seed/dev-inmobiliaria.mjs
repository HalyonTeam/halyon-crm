// Inmobiliaria de demostración (solo desarrollo): "Inmobiliaria del Lago",
// en Tandil, con la plantilla Inmobiliaria. Datos inventados y realistas:
// consultas en cada etapa, propiedades en cartera y visitas agendadas.
// Se entra con inmo@demo.test (Laura). Se puede correr las veces que haga falta.
import { randomBytes } from 'node:crypto';
import { a, charla, conPlan, hasta, j, q, whatsappDeEjemplo } from '../scripts/seed-comun.mjs';

const WS = 'd0000000-0000-4000-8000-000000000002';
const WHATSAPP = 'd0000000-0000-4000-8000-0000000000a2'; // cuenta de WhatsApp de ejemplo

const CLIENTES = [
  ['c1', 'Julián Paredes', '+5492494000125', 'julian.paredes@example.com'],
  ['c2', 'Mariana Quiroga', '+5492494000126', null],
  ['c3', 'Esteban Lucero', '+5492494000127', 'e.lucero@example.com'],
  ['c4', 'Natalia Ferreyra', '+5492494000128', null],
  ['c5', 'Gonzalo Iturbe', '+5492494000129', null],
  ['c6', 'Silvia Olmedo', '+5492494000130', 'silvia.olmedo@example.com'],
  ['c7', 'Ramiro Villalba', '+5492494000131', null],
  ['c8', 'Carolina Peralta', '+5492494000132', null],
  ['c9', 'Héctor Domínguez', '+5492494000133', 'hector.dominguez@example.com'],
  ['c10', 'Lorena Sayago', '+5492494000134', null],
  ['c11', 'Fernando Arce', '+5492494000135', null],
  ['c12', 'Paola Giménez', '+5492494000136', 'paola.gimenez@example.com'],
  ['c13', 'Diego Martínez', '+5492494000137', null],
  ['c14', 'Andrea Molina', '+5492494000138', null],
  ['c15', 'Sebastián Rey', '+5492494000139', null],
  ['c16', 'Cecilia Ponce', '+5492494000140', 'ceci.ponce@example.com'],
  ['c17', 'Agustina Rivas', '+5492494000141', null],
  ['c18', 'Matías Olivera', '+5492494000142', 'matias.olivera@example.com'],
  ['c19', 'Rosa Benítez', '+5492494000143', null],
  ['c20', 'Franco Medina', '+5492494000144', null],
];

// [id, cliente, título, etapa, semáforo, necesidad, campos, problema, próximo paso, días al paso (o [días, hora]), días en etapa]
const CONSULTAS = [
  ['l1', 'c1', 'Busca alquilar · Julián Paredes', 'nuevo', null, 'alquiler', { zona: 'Centro', ambientes: '2' }, null, 'Responderle la consulta', [0, '09:30'], 0],
  ['l2', 'c2', 'Busca comprar · Mariana Quiroga', 'visita', 'verde', 'compra', { zona: 'Villa del Lago', presupuesto: 'hasta USD 120.000', ambientes: '3' }, 'Se muda con su familia en marzo', 'Visita a la casa de Los Aromos', [0, '17:00'], 1],
  ['l3', 'c3', 'Quiere vender · Esteban Lucero', 'interesado', 'verde', 'venta', { zona: 'Barrio Norte' }, 'Heredó la casa de los padres', 'Tasación en la casa de Chacabuco', [1, '10:00'], 2],
  ['l4', 'c4', 'Busca alquilar · Natalia Ferreyra', 'visita', 'verde', 'alquiler', { zona: 'Centro', presupuesto: 'hasta $ 450.000', ambientes: '2' }, 'Trabaja en el centro, sin auto', 'Visita al depto de San Martín', [0, '11:00'], 1],
  ['l5', 'c5', 'Busca comprar · Gonzalo Iturbe', 'seguimiento', 'amarillo', 'compra', { zona: 'Centro o Villa del Lago', presupuesto: 'USD 70.000 a 90.000' }, 'Espera vender su departamento primero', 'Mandarle las opciones de USD 80.000', [-2, '12:00'], 6],
  ['l6', 'c6', 'Pide tasación · Silvia Olmedo', 'oferta', 'verde', 'tasacion', { zona: 'La Movediza' }, 'Quiere saber cuánto vale antes de decidir', 'Llevarle la tasación firmada', [-1, '17:00'], 7],
  ['l7', 'c7', 'Busca alquilar · Ramiro Villalba', 'contactado', 'verde', 'alquiler', { zona: 'Cerca de la Universidad', presupuesto: 'hasta $ 380.000', ambientes: '1' }, 'Estudiante, entra en febrero', 'Pasarle monoambientes cerca de la facu', [0, '12:00'], 3],
  ['l8', 'c8', 'Busca comprar · Carolina Peralta', 'cerrada', 'verde', 'compra', { zona: 'Villa del Lago', presupuesto: 'USD 115.000' }, null, null, null, 20],
  ['l9', 'c9', 'Quiere vender · Héctor Domínguez', 'descartada', 'rojo', 'venta', { zona: 'Barrio Norte' }, null, null, null, 15],
  // Historial de las últimas semanas (para Reportes)
  ['l10', 'c10', 'Busca alquilar · Lorena Sayago', 'cerrada', 'verde', 'alquiler', { zona: 'Centro', presupuesto: 'hasta $ 400.000', ambientes: '2' }, null, null, null, 9],
  ['l11', 'c11', 'Busca comprar · Fernando Arce', 'descartada', 'amarillo', 'compra', { zona: 'Villa del Lago' }, null, null, null, 12],
  ['l12', 'c12', 'Pide tasación · Paola Giménez', 'cerrada', 'verde', 'tasacion', { zona: 'Centro' }, null, null, null, 18],
  ['l13', 'c13', 'Busca alquilar · Diego Martínez', 'descartada', 'rojo', 'alquiler', { zona: 'Cerca de la Universidad' }, null, null, null, 22],
  ['l14', 'c14', 'Busca alquilar · Andrea Molina', 'visita', 'verde', 'alquiler', { zona: 'centro', presupuesto: 'hasta $ 500.000', ambientes: '3' }, 'Viene con dos chicos', 'Confirmar la visita del sábado', [1, '12:00'], 3],
  ['l15', 'c15', 'Busca comprar · Sebastián Rey', 'seguimiento', 'amarillo', 'compra', { zona: 'La Movediza', presupuesto: 'USD 60.000' }, 'Busca lote para construir', 'Pasarle el lote de La Movediza', [-3, '10:00'], 5],
  ['l16', 'c16', 'Quiere vender · Cecilia Ponce', 'cerrada', 'verde', 'venta', { zona: 'Barrio Norte' }, null, null, null, 25],
  // Consultas que entraron estos días: dos todavía sin próximo paso
  ['l17', 'c17', 'Busca alquilar · Agustina Rivas', 'nuevo', null, 'alquiler', { zona: 'Centro', ambientes: '2' }, null, null, null, 0],
  ['l18', 'c18', 'Busca comprar · Matías Olivera', 'nuevo', null, 'compra', { zona: 'Villa Italia', presupuesto: 'hasta USD 95.000' }, null, null, null, 1],
  ['l19', 'c19', 'Pide tasación · Rosa Benítez', 'contactado', 'verde', 'tasacion', { zona: 'Centro' }, 'Quiere vender el depto de su mamá', 'Pasar a ver el depto', [0, '15:30'], 1],
  ['l20', 'c20', 'Busca alquilar · Franco Medina', 'interesado', 'amarillo', 'alquiler', { zona: 'Cerca de la Universidad', presupuesto: 'hasta $ 350.000', ambientes: '1' }, 'Necesita garantía propietaria', 'Mandarle los requisitos de la garantía', [-1, '10:00'], 4],
];

const COMISION = { l8: [3450, 'USD'], l10: [400000, 'ARS'], l12: [80000, 'ARS'], l16: [2800, 'USD'] };
const CANAL = ['whatsapp', 'whatsapp', 'referido', 'instagram', 'whatsapp', 'directo'];
const CANAL_DE = { l17: 'whatsapp', l18: 'instagram' }; // las que entraron estos días
const RECORRIDO = ['nuevo', 'contactado', 'interesado', 'visita', 'seguimiento', 'oferta'];
const MOTIVOS = { l9: 'Decidió no vender por ahora', l11: 'Compró con otra inmobiliaria', l13: 'No le alcanzó el presupuesto' };
/** Por qué etapas pasó cada consulta hasta llegar a la actual. */
function recorrido(etapa, id) {
  if (etapa === 'cerrada') return [...RECORRIDO, 'cerrada'];
  if (etapa === 'descartada') return [...RECORRIDO.slice(0, id === 'l13' ? 2 : 4), 'descartada'];
  return RECORRIDO.slice(0, RECORRIDO.indexOf(etapa) + 1);
}

// [id, nombre, etapa, cliente dueño, datos de la propiedad, pasos hechos]
const PROPIEDADES = [
  ['p1', 'Depto 2 ambientes en San Martín al 800', 'publicada', 'c1', { tipo: 'departamento', operacion: 'alquiler', direccion: 'San Martín 845, Centro', precio: 420000, moneda_precio: 'ARS', ambientes: 2, dormitorios: 1, banos: 1, m2_cubiertos: 48, expensas: 55000, amenities: 'balcón, apto mascotas' }, 5],
  ['p2', 'Casa 4 ambientes con parque en Villa del Lago', 'publicada', 'c8', { tipo: 'casa', operacion: 'venta', direccion: 'Los Aromos 230, Villa del Lago', precio: 118000, moneda_precio: 'USD', ambientes: 4, dormitorios: 3, banos: 2, m2_cubiertos: 140, m2_totales: 600, cocheras: 1, antiguedad: 12, amenities: 'parrilla, pileta, apto crédito' }, 5],
  ['p3', 'Casa en Barrio Norte (sucesión)', 'captacion', 'c3', { tipo: 'casa', operacion: 'venta', direccion: 'Chacabuco 1450, Barrio Norte', ambientes: 5, dormitorios: 3, banos: 2, m2_cubiertos: 180, antiguedad: 40 }, 1],
  ['p4', 'Monoambiente frente a la Universidad', 'reservada', null, { tipo: 'departamento', operacion: 'alquiler', direccion: 'Paraje Arroyo Seco 12', precio: 350000, moneda_precio: 'ARS', ambientes: 1, banos: 1, m2_cubiertos: 32 }, 5],
  ['p5', 'Lote 600 m² en La Movediza', 'captacion', 'c6', { tipo: 'lote', operacion: 'venta', direccion: 'Calle 14 s/n, La Movediza', m2_totales: 600 }, 2],
  ['p6', 'PH 3 ambientes con patio', 'cerrada', null, { tipo: 'ph', operacion: 'venta', direccion: 'Pinto 560', precio: 92000, moneda_precio: 'USD', ambientes: 3, dormitorios: 2, banos: 1, m2_cubiertos: 85 }, 5],
];

const PASOS = ['Tasación', 'Fotos', 'Documentación (título y planos)', 'Publicada en portales', 'Cartel'];

export default async function ({ sql }) {
  const ids = {};
  const id = (k) => (ids[k] ??= crypto.randomUUID());
  const config = {
    negocio: { descripcion: 'Venta, alquiler y tasaciones en Tandil desde 1998.', ciudad: 'Tandil', horarios: { 0: [], 1: [['09:00', '13:00'], ['16:00', '19:30']], 2: [['09:00', '13:00'], ['16:00', '19:30']], 3: [['09:00', '13:00'], ['16:00', '19:30']], 4: [['09:00', '13:00'], ['16:00', '19:30']], 5: [['09:00', '13:00'], ['16:00', '19:30']], 6: [['10:00', '13:00']] } },
  };
  const f = [];
  for (const t of ['actividad', 'appointments', 'tasks', 'projects', 'reuniones', 'mensajes', 'conversaciones', 'leads', 'contacts']) f.push(`delete from public.${t} where workspace_id = '${WS}';`);
  f.push(`delete from public.workspaces where id = '${WS}';`);
  f.push(`insert into public.workspaces (id, name, slug, commercial_name, brand_color, primary_module, sales_enabled, appointments_enabled, ai_features_enabled, business_type, plantillas, config)
values ('${WS}', 'Inmobiliaria del Lago', 'inmobiliaria-del-lago', 'Inmobiliaria del Lago', '#0369A1', 'sales', true, false, true, 'inmobiliaria', '{inmobiliaria}', ${j(config)});`);
  f.push(`insert into public.team_members (id, workspace_id, email, name, role, status, firebase_uid, invited_at, accepted_at) values ('${id('laura')}', '${WS}', 'inmo@demo.test', 'Laura', 'owner', 'activo', 'dev-inmo', now(), now());`);
  f.push(`insert into public.tenant_modules (workspace_id, module_key, enabled) values ('${WS}', 'sales', true);`);
  // Plan del catálogo (antes quedaba sin plan si este seed corría después de dev-super-admin)
  f.push(conPlan(WS, 'pro'));
  f.push(`insert into public.ai_settings (workspace_id, module_key, preferred_provider, provider_chain) values ('${WS}', 'sales', 'openai', '{openai}');`);
  CLIENTES.forEach(([k, n, tel, mail], i) =>
    f.push(`insert into public.contacts (id, workspace_id, name, phone, email, source, ciudad, created_at) values ('${id(k)}', '${WS}', ${q(n)}, ${q(tel)}, ${q(mail)}, '${i % 2 ? 'whatsapp' : 'otro'}', 'Tandil', now() - interval '${30 - i} days');`),
  );
  for (const [k, c, titulo, etapa, sem, nec, campos, problema, paso, diasPaso, diasEtapa] of CONSULTAS) {
    const cerrada = ['cerrada', 'descartada'].includes(etapa);
    f.push(`insert into public.leads (id, workspace_id, contact_id, title, stage, semaforo, necesidad, campos, problema, proxima_accion, proxima_accion_at, channel, assigned_to, etapa_cambiada_at, cerrada_at, motivo_descarte, monto, moneda, contact_name, contact_phone, created_at)
values ('${id(k)}', '${WS}', '${id(c)}', ${q(titulo)}, '${etapa}', ${q(sem)}, ${q(nec)}, ${j(campos)}, ${q(problema)}, ${q(paso)}, ${diasPaso === null ? 'null' : q(Array.isArray(diasPaso) ? a(...diasPaso) : a(diasPaso))}, '${CANAL_DE[k] ?? CANAL[Number(k.slice(1)) % CANAL.length]}', '${id('laura')}', now() - interval '${diasEtapa} days', ${cerrada ? `now() - interval '${Math.max(1, diasEtapa - 2)} days'` : 'null'}, ${etapa === 'descartada' ? q(MOTIVOS[k]) : 'null'}, ${COMISION[k]?.[0] ?? 'null'}, '${COMISION[k]?.[1] ?? 'ARS'}', ${q(CLIENTES.find((x) => x[0] === c)[1])}, ${q(CLIENTES.find((x) => x[0] === c)[2])}, now() - interval '${diasEtapa + 3} days');`);
  }
  // Historial de etapas: de la consulta nueva a la etapa actual, repartido en el tiempo
  for (const [k, , , etapa, , , , , , , diasEtapa] of CONSULTAS) {
    const pasos = recorrido(etapa, k);
    const inicio = diasEtapa + 3;
    const cada = pasos.length > 1 ? (inicio - diasEtapa) / (pasos.length - 1) : 0;
    f.push(`insert into public.actividad (workspace_id, lead_id, tipo, detalle, autor_nombre, created_at) values ('${WS}', '${id(k)}', 'oportunidad_creada', ${j({ etapa: 'nuevo' })}, 'Laura', now() - interval '${inicio} days');`);
    pasos.slice(1).forEach((a, i) =>
      f.push(`insert into public.actividad (workspace_id, lead_id, tipo, detalle, autor_nombre, created_at) values ('${WS}', '${id(k)}', 'etapa', ${j({ de: pasos[i], a })}, 'Laura', now() - interval '${Math.round((inicio - cada * (i + 1)) * 24)} hours');`),
    );
  }
  for (const [k, nombre, etapa, cliente, datos, hechos] of PROPIEDADES) {
    const entregables = PASOS.map((texto, i) => ({ id: `e${i + 1}`, texto, hecho: i < hechos }));
    f.push(`insert into public.projects (id, workspace_id, name, stage, contact_id, client_name, rubro_data, entregables, assigned_to, monto, moneda, share_enabled, share_token, share_campos, created_at, etapa_cambiada_at, terminado_at)
values ('${id(k)}', '${WS}', ${q(nombre)}, '${etapa}', ${cliente ? `'${id(cliente)}'` : 'null'}, ${q(cliente ? CLIENTES.find((x) => x[0] === cliente)[1] : null)}, ${j(datos)}, ${j(entregables)}, '${id('laura')}', ${datos.operacion === 'venta' && datos.precio ? Math.round(datos.precio * 0.03) : 'null'}, ${datos.moneda_precio === 'USD' ? "'USD'" : "'ARS'"}, ${['p1', 'p2'].includes(k)}, ${['p1', 'p2'].includes(k) ? q(`demo-lago-${randomBytes(8).toString('hex')}`) : 'null'}, ${j({ entregables: true, entrega: false, cliente: false, propiedad: true })}, now() - interval '20 days', now() - interval '4 days', ${etapa === 'cerrada' ? "now() - interval '2 days'" : 'null'});`);
  }
  // Visitas y tasaciones: dos hoy, la tasación de mañana y la del sábado (cada
  // consulta en "Visita" tiene su visita)
  const sabado = hasta(6);
  f.push(`insert into public.reuniones (workspace_id, contact_id, lead_id, titulo, inicio, fin, estado, origen, creada_por) values
('${WS}', '${id('c4')}', '${id('l4')}', 'Visita · Depto San Martín 845', ${q(a(0, '11:00'))}, ${q(a(0, '11:45'))}, 'agendada', 'bot', '${id('laura')}'),
('${WS}', '${id('c2')}', '${id('l2')}', 'Visita · Casa Los Aromos 230', ${q(a(0, '17:00'))}, ${q(a(0, '18:00'))}, 'agendada', 'manual', '${id('laura')}'),
('${WS}', '${id('c3')}', '${id('l3')}', 'Tasación · Casa Chacabuco 1450', ${q(a(1, '10:00'))}, ${q(a(1, '11:00'))}, 'agendada', 'manual', '${id('laura')}'),
('${WS}', '${id('c14')}', '${id('l14')}', 'Visita · Casa 3 ambientes en el Centro', ${q(a(sabado, '11:00'))}, ${q(a(sabado, '11:45'))}, 'agendada', 'manual', '${id('laura')}'),
('${WS}', '${id('c8')}', '${id('l8')}', 'Visita con Carolina Peralta', ${q(a(-18, '10:00'))}, ${q(a(-18, '10:30'))}, 'hecha', 'manual', '${id('laura')}');`);
  // Tareas: dos vencidas, dos para hoy y una para mañana
  f.push(`insert into public.tasks (workspace_id, title, due_date, status, priority, contact_id, lead_id, assigned_to, created_at) values
('${WS}', 'Renovar la publicación en Zonaprop', ${q(a(-1, '10:00'))}, 'pendiente', 'media', null, null, '${id('laura')}', now() - interval '4 days'),
('${WS}', 'Mandarle a Gonzalo las opciones de USD 80.000', ${q(a(-2, '12:00'))}, 'pendiente', 'alta', '${id('c5')}', '${id('l5')}', '${id('laura')}', now() - interval '6 days'),
('${WS}', 'Llamar a Silvia por la tasación firmada', ${q(a(0, '12:30'))}, 'pendiente', 'alta', '${id('c6')}', '${id('l6')}', '${id('laura')}', now() - interval '2 days'),
('${WS}', 'Pedir planos a Esteban para la tasación', ${q(a(0, '16:00'))}, 'pendiente', 'media', '${id('c3')}', '${id('l3')}', '${id('laura')}', now() - interval '1 day'),
('${WS}', 'Sacar fotos del lote de La Movediza', ${q(a(1, '15:00'))}, 'pendiente', 'baja', null, null, '${id('laura')}', now() - interval '1 day');`);
  // WhatsApp de ejemplo: tres charlas esperan respuesta
  f.push(whatsappDeEjemplo(WS, { id: WHATSAPP, nombre: 'WhatsApp Inmobiliaria', numero: '+54 9 249 400-0002' }));
  const cliente = (k) => {
    const c = CLIENTES.find((x) => x[0] === k);
    return { tel: c[2], contacto: id(k), perfil: c[1] };
  };
  [
    ['c1', [[50, 'in', 'Hola, vi el depto de 2 ambientes de San Martín en Zonaprop. ¿Sigue disponible?'], [48, 'in', '¿Aceptan mascotas? Tengo un gato']]],
    ['c17', [[2 * 60, 'in', 'Buenas! Busco algo de 2 ambientes en el centro, hasta $ 450.000. ¿Tienen?']]],
    ['c4', [[25 * 60, 'in', 'Hola Laura, ¿mañana a las 11 podemos ver el depto?'], [24 * 60, 'out', '¡Hola Natalia! Sí, te espero mañana 11 en San Martín 845.', 'Laura'], [15, 'in', 'Perfecto, estoy saliendo. ¿Toco timbre o te espero en la puerta?']]],
    ['c7', [[3 * 60, 'in', '¿Tienen monoambientes cerca de la Universidad para febrero?'], [2 * 60 + 40, 'out', '¡Hola Ramiro! Sí, tengo dos. Te paso fotos y precios en un rato.', 'Laura']]],
    ['c6', [[26 * 60, 'in', '¿Ya tenés la tasación? Así lo hablo con mis hermanos'], [25 * 60, 'out', 'Hola Silvia, la tengo lista. Mañana te llamo y te la llevo firmada.', 'Laura']]],
  ].forEach(([k, msgs], n) => f.push(charla(WS, WHATSAPP, cliente(k), msgs, `seed-inmo-${n}`)));
  await sql(f.join('\n'));
}
