// Demo de ventas y productos para mostrar a clientes: "Lomada Almacén de
// Campo", de Tandil (inventado): quesos, fiambres, dulces, picadas y cajas de
// regalo. Productos con foto, precio y stock (uno por acabarse y uno sin
// stock), pedidos en cada etapa del embudo (los mayoristas y las cajas de fin
// de año, con monto), charlas atendidas por el agente con la lista de
// precios, tareas y avisos.
import { PLANTILLAS } from '../services/plantillas.js';
import { a, habil, haceDias, hace, idDemo, idPublico, mensajesDeCharla, subir } from './comun.js';

export const N = 13;
const ID = (k) => idDemo(N, k);

export const EMPRESA = {
  clave: 'almacen',
  n: N,
  nombre: 'Lomada Almacén de Campo',
  slug: 'lomada-almacen',
  plantillas: ['ventas'],
  color: '#7A2E2A',
  logo: 'lomada.jpg',
  rubro: 'Ventas y productos',
};

export const EQUIPO = [
  [1, 'Mariana Echeverría', 'duena@lomada.demo.example.com', 'owner', 'Dueña: ventas, productos, la plata y Reportes'],
  [2, 'Lucas Ferrero', 'admin@lomada.demo.example.com', 'admin', 'Administración: pedidos, stock y envíos'],
  [3, 'Nadia Romero', 'ventas@lomada.demo.example.com', 'vendedor', 'Atención: sus charlas y sus pedidos'],
];
const MARI = ID(1);
const LUCAS = ID(2);
const NADIA = ID(3);

// El embudo del almacén: las etapas de Ventas con nombres de almacén
const NOMBRES_ETAPA = { nuevo: 'Consulta nueva', contactado: 'Respondida', propuesta: 'Presupuesto enviado', seguimiento: 'Seña o a coordinar', ganado: 'Vendido', descartado: 'No compró' };
const ETAPAS = Object.entries(NOMBRES_ETAPA).map(([id, nombre]) => ({ ...PLANTILLAS.ventas.embudo.find((e) => e.id === id), nombre }));

export function config() {
  return {
    negocio: {
      descripcion: 'Almacén de campo con quesos, fiambres y dulces de Tandil. Picadas armadas, cajas de regalo y envíos a todo el país.',
      ciudad: 'Tandil',
      horarios: { 0: [['10:00', '14:00']], 1: [], 2: [['09:30', '13:30'], ['16:30', '20:30']], 3: [['09:30', '13:30'], ['16:30', '20:30']], 4: [['09:30', '13:30'], ['16:30', '20:30']], 5: [['09:30', '13:30'], ['16:30', '20:30']], 6: [['09:30', '20:30']] },
    },
    embudo: { etapas: ETAPAS },
    // 09/10: un almacén vende productos, no entrega proyectos: Proyectos no va en el menú
    proyectos: { usar: false },
    bot: { sin_precios: false },
    // CV-200 (12/10): la tienda nueva usa estos textos (Configuración → Tu tienda)
    pagina: {
      direccion: 'Rodríguez 840, Tandil',
      whatsapp: '+54 9 249 400-0400',
      instagram: 'lomada.almacen',
      titulo: 'Sabores de campo de Tandil',
      bienvenida: 'Quesos estacionados, fiambres de bodega y dulces caseros. Armamos picadas y cajas de regalo: retirás por el local o te lo mandamos.',
    },

    // El agente ofrece visitas o reuniones en el horario de atención (desde Beta, sin esto no ofrece)
    reuniones: { modo: 'atencion' },
    // CV-170 (12/10): el demo de Pedidos, con la tienda web, la caja del mostrador y envíos
    pedidos: {
      usar: true,
      web: true,
      caja: true,
      entrega: { retiro: true, envio: true, costo_envio: 2500 },
      pagos: { efectivo: true, transferencia: true, alias: 'lomada.almacen' },
    },
  };
}

// [k, nombre, categoría, precio, stock, alerta, foto, descripción, etiquetas]
const PRODUCTOS = [
  [1, 'Queso sardo estacionado (1 kg)', 'quesos', 18500, 24, 5, 'queso-sardo', 'Estacionado 8 meses en Tandil. Ideal para rallar o para picada.', ['más vendido']],
  [2, 'Salame quintero (400 g)', 'fiambres', 9800, 40, 10, 'salame-quintero', 'Receta de campo, estacionado en bodega natural.', ['más vendido']],
  [3, 'Bondiola curada feteada (200 g)', 'fiambres', 7200, 6, 10, 'bondiola', 'Feteada al momento y envasada al vacío.', []],
  [4, 'Dulce de leche casero (450 g)', 'dulces', 5400, 30, 8, 'dulce-de-leche', 'Hecho con leche de tambo, en paila de cobre.', []],
  [5, 'Miel de las sierras (500 g)', 'dulces', 6900, 18, 5, 'miel', 'Miel pura de flores silvestres de Tandil.', []],
  [6, 'Alfajores de maicena (caja x 12)', 'dulces', 8500, 0, 6, 'alfajores', 'Caseros, con dulce de leche y coco.', ['sin stock']],
  [7, 'Picada para 4', 'regalos', 32000, 12, 3, 'picada', 'Quesos, fiambres, aceitunas y pan de campo. Se encarga con un día de anticipación.', ['por encargo']],
  [8, 'Caja de regalo Sierras', 'regalos', 45000, 9, 3, 'caja-regalo', 'Caja de madera con queso, salame, dulce de leche y un vino de la zona.', ['fin de año']],
];
// CV-170: la picada se arma a gusto (muestra las opciones del producto)
// CV-200: los destacados de la tienda (arriba de todo)
const DESTACADOS = new Set([7, 8, 1]);
const OPCIONES = {
  7: [
    { nombre: 'Tamaño', tipo: 'una', obligatoria: true, opciones: [{ nombre: 'Para 4', precio: 0 }, { nombre: 'Para 8', precio: 30000 }] },
    { nombre: 'Agregados', tipo: 'varias', obligatoria: false, max: 3, opciones: [{ nombre: 'Aceitunas extra', precio: 2500 }, { nombre: 'Pan de campo', precio: 3000 }, { nombre: 'Vino de la zona', precio: 12000 }] },
  ],
};
const CATEGORIAS = [
  [50, 'quesos', 'Quesos', '#B7792B'],
  [51, 'fiambres', 'Fiambres', '#7A2E2A'],
  [52, 'dulces', 'Dulces', '#C98BA8'],
  [53, 'regalos', 'Picadas y regalos', '#5E6B3A'],
];
const precio = (n) => `$ ${n.toLocaleString('es-AR')}`;

export const INFO = `Lo que tenés que saber de Lomada Almacén de Campo:
- Estamos en Rodríguez 840, Tandil. Abrimos de martes a viernes de 9:30 a 13:30 y de 16:30 a 20:30, los sábados de corrido de 9:30 a 20:30 y los domingos de 10 a 14. Los lunes, cerrado.
- Precios de hoy:
${PRODUCTOS.map(([, nombre, , p, stock]) => `  - ${nombre}: ${precio(p)}${stock === 0 ? ' (ahora sin stock, vuelve la semana que viene)' : ''}`).join('\n')}
- Envíos: en Tandil, $ 3.500 (gratis desde $ 40.000), el mismo día si pedís antes de las 13. Al resto del país por correo, en 2 a 5 días hábiles; el costo depende del destino.
- Pagos: efectivo, transferencia, Mercado Pago y tarjetas.
- Las picadas se encargan con un día de anticipación. Para eventos de más de 20 personas o cajas de regalo para empresas, se arma un presupuesto: pedí cuántas personas o cajas y para qué fecha, y pasale la charla a Mariana.`;

const CLIENTES = [
  [500, 'Restaurante El Molino', '+5492494000501', 'compras@elmolino.example.com', 'referido'],
  [501, 'Estudio Contable Ruiz', '+5492494000502', 'admin@estudioruiz.example.com', 'landing'],
  [502, 'Laura Gentile', '+5492494000503', null, 'whatsapp'],
  [503, 'Martín Bravo', '+5492494000504', null, 'instagram'],
  [504, 'Hotel Las Sierras', '+5492494000505', 'reservas@hotellassierras.example.com', 'directo'],
  [505, 'Paula Herrera', '+5492494000506', null, 'whatsapp'],
  [506, 'Diego Ferrari', '+5492494000507', null, 'instagram'],
  [507, 'Cecilia Núñez', '+5492494000508', 'ceci.nunez@example.com', 'whatsapp'],
  [508, 'Club Náutico Lago', '+5492494000509', null, 'referido'],
  [509, 'Silvina Ruiz', '+5492494000510', null, 'landing'],
  [510, 'Andrés Molina', '+5492494000511', null, 'whatsapp'],
  [511, 'Gabriela Soto', '+5492494000512', null, 'instagram'],
];
const INSTAGRAM = { 503: 'martin.bravo', 506: 'diegoferrari.ok', 511: 'gabisoto_' };

// [k, cliente, título, etapa, próximo paso, [días, hora], monto, asignada, días en etapa, problema]
const PEDIDOS = [
  [600, 501, '40 cajas de regalo de fin de año · Estudio Contable Ruiz', 'propuesta', 'Llamar para cerrar el presupuesto de las cajas', [1, '11:00'], 1800000, MARI, 2, 'Regalo para sus clientes, entrega el 15 de diciembre'],
  [601, 500, 'Pedido mensual de quesos y fiambres · El Molino', 'seguimiento', 'Coordinar la entrega del jueves', [2, '10:00'], 420000, LUCAS, 1, null],
  [602, 504, 'Picadas para el evento del hotel (60 personas)', 'contactado', 'Mandarles el presupuesto de las picadas', [0, '17:00'], null, MARI, 0, 'Evento de una empresa el sábado 24'],
  [603, 502, 'Picada para 4 y dos dulces · Laura Gentile', 'seguimiento', 'Preparar el pedido para el sábado', [habil(4), '10:00'], 42800, NADIA, 0, null],
  [604, 503, 'Envío a Córdoba · Martín Bravo', 'contactado', 'Cotizar el envío por correo', [0, '13:00'], 64000, NADIA, 0, null],
  [605, 508, 'Picadas para la cena del club', 'nuevo', null, null, null, null, 0, null],
  [606, 506, 'Consulta por alfajores · Diego Ferrari', 'nuevo', null, null, null, null, 0, null],
  [607, 505, '3 cajas Sierras · Paula Herrera', 'ganado', null, null, 135000, NADIA, 3, null],
  [608, 507, 'Queso y salame para regalar · Cecilia Núñez', 'ganado', null, null, 28300, NADIA, 6, null],
  [609, 500, 'Pedido de septiembre · El Molino', 'ganado', null, null, 398000, LUCAS, 12, null],
  [610, 509, 'Picada para 8 · Silvina Ruiz', 'ganado', null, null, 64000, NADIA, 9, null],
  [611, 510, 'Caja de regalo para un cumpleaños', 'descartado', null, null, null, NADIA, 15, null],
  [612, 511, 'Pedido de dulces · Gabriela Soto', 'ganado', null, null, 24600, NADIA, 20, null],
];
const RECORRIDO = ['nuevo', 'contactado', 'propuesta', 'seguimiento'];

const CHARLAS = [
  [502, 'whatsapp', NADIA, [
    [130, 'in', 'Hola! ¿Cuánto sale la picada para 4? La quiero para el sábado'],
    [129, 'bot', '¡Hola Laura! La picada para 4 sale $ 32.000: quesos, fiambres, aceitunas y pan de campo. Se encarga con un día de anticipación, así que para el sábado estás a tiempo. ¿La retirás o te la enviamos?'],
    [120, 'in', 'Enviada! Y sumame dos dulces de leche'],
    [119, 'bot', 'Perfecto: picada para 4 ($ 32.000) y dos dulces de leche caseros ($ 10.800) = $ 42.800. Como supera los $ 40.000, el envío en Tandil es gratis 🙌 ¿A qué dirección y en qué horario te la llevamos?'],
    [110, 'in', 'Av. Santamarina 1200, a las 12 si se puede'],
    [100, NADIA, '¡Hola Laura, soy Nadia! Te lo agendo para el sábado a las 12 en Santamarina 1200. Podés pagar por transferencia o al recibir. ¡Gracias!'],
  ]],
  [503, 'instagram', NADIA, [
    [26 * 60, 'in', 'Hola! ¿Hacen envíos a Córdoba capital?'],
    [26 * 60 - 1, 'bot', '¡Hola Martín! Sí, enviamos a todo el país por correo y llega en 2 a 5 días hábiles. ¿Qué te gustaría pedir? Así te cotizamos el envío.'],
    [25 * 60, 'in', 'Dos quesos sardos, dos salames y una miel'],
    [25 * 60 - 1, 'bot', 'Genial: 2 quesos sardos ($ 37.000), 2 salames quinteros ($ 19.600) y una miel de las sierras ($ 6.900) suman $ 63.500 más el envío. Nadia te pasa el costo del correo a Córdoba en un rato.'],
  ]],
  [504, 'whatsapp', MARI, [
    [5 * 60, 'in', 'Buenas tardes, les escribo del Hotel Las Sierras. Necesitamos picadas para un evento de 60 personas el sábado 24'],
    [5 * 60 - 1, 'bot', '¡Hola! Qué bueno, con gusto. Para un evento de 60 personas armamos un presupuesto a medida. Ya le pasé la charla a Mariana, la dueña, que te escribe hoy con las opciones.'],
    [4 * 60, MARI, 'Hola, soy Mariana. ¡Gracias por escribirnos! Hoy a la tarde te mando dos propuestas: una de picada clásica y otra con quesos especiales. ¿Tienen alguna restricción (sin TACC, vegetarianos)?'],
    [3 * 60, 'in', 'Unas 6 personas celíacas'],
  ]],
  [506, 'instagram', null, [
    [16, 'in', 'Hola, ¿tienen alfajores de maicena?'],
    [15, 'bot', '¡Hola Diego! Los alfajores de maicena caseros (caja de 12, $ 8.500) están sin stock en este momento: vuelven la semana que viene. ¿Querés que te avise apenas lleguen?'],
    [6, 'in', 'Sí, avisame porfa. ¿Y el dulce de leche tienen?'],
  ]],
  [507, 'whatsapp', null, [
    [7 * 24 * 60, 'in', 'Hola, quería un queso y un salame para regalar, ¿me los envuelven?'],
    [7 * 24 * 60 - 1, 'bot', '¡Hola Cecilia! Sí, los envolvemos para regalo sin cargo. El queso sardo sale $ 18.500 y el salame quintero $ 9.800: total $ 28.300. ¿Los retirás por Rodríguez 840 o te los enviamos?'],
    [7 * 24 * 60 - 10, 'in', 'Los retiro mañana'],
    [7 * 24 * 60 - 11, 'bot', '¡Perfecto! Te los dejamos listos y envueltos para mañana. Abrimos de 9:30 a 13:30 y de 16:30 a 20:30.'],
  ]],
];

export function filas(ws, { cuentas }) {
  const product_categories = CATEGORIAS.map(([k, , name, color]) => ({ id: ID(k), workspace_id: ws, name, color }));
  const categoria = (clave) => ID(CATEGORIAS.find((c) => c[1] === clave)[0]);
  const products = PRODUCTOS.map(([k, name, cat, p, stock, alerta, foto, description, tags]) => ({ id: idPublico(N, k), workspace_id: ws, name, sku: `LOM-${String(k).padStart(3, '0')}`, description, kind: 'fisico', category_id: categoria(cat), precio: p, moneda: 'ARS', stock, stock_alert: alerta, active: true, tags, share_token: `lomada-${foto}`, image_path: `${ws}/productos/${foto}.jpg`, opciones: OPCIONES[k] ?? [], destacado: DESTACADOS.has(k), created_at: haceDias(90 - k) }));
  const contacts = CLIENTES.map(([k, name, phone, email, source], i) => ({ id: ID(k), workspace_id: ws, name, phone, email, source, ciudad: 'Tandil', module_key: 'sales', instagram: INSTAGRAM[k] ?? null, custom_fields: INSTAGRAM[k] ? { instagram_psid: INSTAGRAM[k] } : {}, company: /^(Restaurante|Estudio|Hotel|Club)/.test(name) ? name : null, created_at: haceDias(120 - i * 7) }));
  const leads = PEDIDOS.map(([k, c, title, stage, paso, cuando, monto, asignada, dias, problema]) => {
    const cl = CLIENTES.find((x) => x[0] === c);
    const cerrada = ['ganado', 'descartado'].includes(stage);
    return { id: ID(k), workspace_id: ws, contact_id: ID(c), title, stage, semaforo: cerrada ? null : stage === 'nuevo' ? null : 'verde', necesidad: null, campos: {}, problema, proxima_accion: paso, proxima_accion_at: cuando ? a(cuando[0], cuando[1]) : null, channel: cl[4] === 'directo' ? 'directo' : cl[4], assigned_to: asignada, etapa_cambiada_at: haceDias(dias), cerrada_at: cerrada ? haceDias(dias) : null, motivo_descarte: stage === 'descartado' ? 'Le pareció caro el envío' : null, monto, moneda: 'ARS', contact_name: cl[1], contact_phone: cl[2], created_at: haceDias(dias + 2) };
  });
  const actividad = PEDIDOS.flatMap(([k, , , stage, , , , asignada, dias]) => {
    const pasos = stage === 'ganado' ? [...RECORRIDO, 'ganado'] : stage === 'descartado' ? ['nuevo', 'contactado', 'descartado'] : RECORRIDO.slice(0, RECORRIDO.indexOf(stage) + 1);
    const autor = asignada === MARI ? 'Mariana Echeverría' : asignada === LUCAS ? 'Lucas Ferrero' : 'Nadia Romero';
    return [{ workspace_id: ws, lead_id: ID(k), tipo: 'oportunidad_creada', detalle: { etapa: 'nuevo' }, autor_nombre: autor, created_at: haceDias(dias + 2) }, ...pasos.slice(1).map((p, i) => ({ workspace_id: ws, lead_id: ID(k), tipo: 'etapa', detalle: { de: pasos[i], a: p }, autor_nombre: autor, created_at: hace(Math.round((dias + 2 - (2 / pasos.length) * (i + 1)) * 24 * 60)) }))];
  });
  const t = (k, title, dia, hora, priority, quien, lead = null) => ({ id: ID(k), workspace_id: ws, title, due_date: a(dia, hora), status: 'pendiente', priority, assigned_to: quien, created_by: quien, lead_id: lead ? ID(lead) : null, created_at: haceDias(Math.max(1, 2 - dia)) });
  const tasks = [
    t(800, 'Reponer bondiola: quedan 6', 0, '10:00', 'alta', LUCAS),
    t(801, 'Pedir alfajores al proveedor', -1, '12:00', 'alta', LUCAS),
    t(802, 'Mandar presupuesto de picadas al hotel', 0, '17:00', 'alta', MARI, 602),
    t(803, 'Avisarle a Diego cuando lleguen los alfajores', 5, '10:00', 'baja', NADIA, 606),
    t(804, 'Subir a Instagram la caja de fin de año', 1, '19:00', 'media', NADIA),
  ];
  const mensajes = CHARLAS.flatMap(([c, canal, , msgs], i) => {
    const cl = CLIENTES.find((x) => x[0] === c);
    return mensajesDeCharla({ n: N, ws, cuenta: cuentas[canal], ref: canal === 'instagram' ? `ig:${INSTAGRAM[c]}` : cl[2], contactoId: ID(c), perfil: cl[1], mensajes: msgs, base: 2000 + i * 20 });
  });
  const asignaciones = CHARLAS.filter((c) => c[2]).map(([c, canal, quien]) => ({ ref: canal === 'instagram' ? `ig:${INSTAGRAM[c]}` : CLIENTES.find((x) => x[0] === c)[2], cuenta: cuentas[canal].clave, quien }));
  const notificaciones = [
    { workspace_id: ws, tipo: 'oportunidad', titulo: 'Pedido nuevo: Club Náutico Lago', cuerpo: 'Picadas para la cena del club', link: '/crm/embudo', created_at: hace(35) },
    { workspace_id: ws, tipo: 'stock', titulo: 'Queda poco: Bondiola curada feteada', cuerpo: 'Quedan 6 (aviso en 10)', link: '/crm/productos', created_at: hace(180) },
  ];
  // Las fotos de los productos (se suben después de crearlos)
  const despues = async () => {
    for (const [, , , , , , foto] of PRODUCTOS) await subir(`productos/${foto}.jpg`, `${ws}/productos/${foto}.jpg`);
  };
  return { tablas: { product_categories, products, contacts, leads, actividad, tasks, mensajes, notificaciones }, asignaciones, despues };
}
