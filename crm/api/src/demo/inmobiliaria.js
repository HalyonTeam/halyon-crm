// Demo de inmobiliaria para mostrar a clientes: "Brezo Propiedades", de Tandil
// (inventada). 13 propiedades con fotos, interesados en cada etapa del
// embudo, charlas por WhatsApp e Instagram que ya atendió el agente, visitas
// y tareas. Todo con fechas relativas a hoy, así siempre parece en uso.
import { textoParaUbicar } from '../services/ubicacion-propiedad.js';
import { a, habil, hace, haceDias, hasta, idDemo, idPublico, mas, mensajesDeCharla } from './comun.js';

export const N = 10;
const ID = (k) => idDemo(N, k);
/** Las propiedades (k = 1 a 13), con id propio para el link público. */
export const ID_PROPIEDAD = (k) => idPublico(N, k);

export const EMPRESA = {
  clave: 'inmobiliaria',
  n: N,
  nombre: 'Brezo Propiedades',
  slug: 'brezo-propiedades',
  plantillas: ['inmobiliaria'],
  color: '#5B2A4A',
  logo: 'brezo.jpg',
  rubro: 'Inmobiliaria',
};

const CIUDAD = 'Tandil';
const HORARIO = [['09:00', '13:00'], ['16:00', '19:30']];

/** El equipo: [k, nombre, mail, rol, qué muestra en el demo]. */
export const EQUIPO = [
  [1, 'Verónica Sosa', 'duena@brezo.demo.example.com', 'owner', 'Dueña: ve todo, la plata y Reportes'],
  [2, 'Pablo Ibarra', 'admin@brezo.demo.example.com', 'admin', 'Administración: propiedades, dueños y comisiones'],
  [3, 'Julieta Ramos', 'asesora@brezo.demo.example.com', 'vendedor', 'Asesora comercial: sus charlas, sus interesados y su agenda'],
];
const VERO = ID(1);
const PABLO = ID(2);
const JULI = ID(3);

export function config() {
  return {
    negocio: {
      descripcion: 'Venta, alquiler y tasaciones de casas, departamentos, lotes y locales en Tandil. Atención personalizada desde 2009.',
      ciudad: CIUDAD,
      horarios: { 0: [], 1: HORARIO, 2: HORARIO, 3: HORARIO, 4: HORARIO, 5: HORARIO, 6: [['10:00', '13:00']] },
    },
    pagina: {
      bienvenida: 'Casas, departamentos y lotes en Tandil. Escribinos y te ayudamos a encontrar tu lugar.',
      direccion: 'Pinto 742, Tandil',
      whatsapp: '+54 9 249 400-0100',
      instagram: 'brezo.propiedades',
      mail: 'hola@brezo.demo.example.com',
      mostrar_precios: true,
    },
    pagina_propiedades: { activa: true, mostrar_precios: true },

    // El agente ofrece visitas o reuniones en el horario de atención (desde Beta, sin esto no ofrece)
    reuniones: { modo: 'atencion' },
  };
}

// ── Los clientes (contactos) ────────────────────────────────────────────────
// [k, nombre, teléfono, mail, origen, hace días]
const CONTACTOS = [
  [500, 'Lucía Fernández', '+5492494000101', 'lucia.fernandez@example.com', 'whatsapp', 2],
  [501, 'Martín Gómez', '+5492494000102', null, 'whatsapp', 1],
  [502, 'Rocío Benítez', '+5492494000103', null, 'whatsapp', 3],
  [503, 'Hernán Castro', '+5492494000104', 'hernan.castro@example.com', 'whatsapp', 5],
  [504, 'Sofía Mansilla', null, null, 'instagram', 4],
  [505, 'Nicolás Paz', null, null, 'instagram', 2],
  [506, 'Camila Rossi', null, null, 'instagram', 0],
  [507, 'Diego Albornoz', '+5492494000108', 'diego.albornoz@example.com', 'referido', 12],
  [508, 'Mariela Quinteros', '+5492494000109', null, 'landing', 8],
  [509, 'Federico Luna', '+5492494000110', null, 'whatsapp', 15],
  [510, 'Gabriela Torres', '+5492494000111', 'gabi.torres@example.com', 'directo', 20],
  [511, 'Ignacio Vidal', '+5492494000112', null, 'whatsapp', 25],
  [512, 'Paula Herrera', '+5492494000113', null, 'instagram', 30],
  [513, 'Tomás Acosta', '+5492494000114', null, 'whatsapp', 9],
  [514, 'Valeria Núñez', '+5492494000115', 'vale.nunez@example.com', 'landing', 6],
  [515, 'Andrés Molina', '+5492494000116', null, 'referido', 40],
  // Dueños de las propiedades
  [520, 'Ricardo Peralta', '+5492494000121', 'ricardo.peralta@example.com', 'referido', 90],
  [521, 'Elena Giménez', '+5492494000122', null, 'directo', 75],
  [522, 'Jorge Domínguez', '+5492494000123', null, 'referido', 120],
  [523, 'Susana Álvarez', '+5492494000124', 'susana.alvarez@example.com', 'directo', 60],
  [524, 'Carlos Méndez', '+5492494000125', null, 'referido', 45],
];
const INSTAGRAM = { 504: 'sofi.mansilla', 505: 'nico.paz.tandil', 506: 'camila.rossi.ok', 512: 'pau.herrera' };

// ── Las propiedades ─────────────────────────────────────────────────────────
// Fotos: archivos/inmobiliaria/pNN-k.jpg
const P = (k, nombre, etapa, datos, extra) => ({ k, nombre, etapa, datos, ...extra });
const cerca = (destacado, lista) => ({ cerca_destacado: destacado, cerca: lista.map(([tipo, nombre, detalle, metros]) => ({ tipo, nombre, detalle, metros })) });
const PLAZA = ['plaza', 'Plaza Independencia', 'Plaza o parque'];
const LAGO = ['plaza', 'Lago del Fuerte', 'Plaza o parque'];
const PARQUE = ['plaza', 'Parque Independencia', 'Plaza o parque'];
const HOSPITAL = ['salud', 'Hospital Ramón Santamarina', 'Salud'];
const COLE = (n, metros) => ['transporte', `Parada de colectivo línea ${n}`, 'Parada de colectivo', metros];
const ESCUELA = (n, metros) => ['escuela', n, 'Escuela', metros];
const SUPER = (n, metros) => ['supermercado', n, 'Supermercado', metros];

export const PROPIEDADES = [
  P(1, 'Casa 4 ambientes con pileta en Las Tunitas', 'publicada',
    { tipo: 'casa', operacion: 'venta', direccion: 'Los Fresnos 1280', barrio: 'Las Tunitas', precio: 185000, moneda_precio: 'USD', ambientes: 4, dormitorios: 3, banos: 2, cocheras: 1, m2_cubiertos: 160, m2_totales: 520, antiguedad: 15, amenities: 'pileta, parrilla, galería, jardín, calefacción por radiadores, hogar a leña, apto crédito hipotecario', lat: -37.3105, lng: -59.1203,
      descripcion: 'Casa de ladrillo visto en una calle tranquila de Las Tunitas. Living comedor con hogar a leña y ventanal al jardín, cocina con desayunador, tres dormitorios (el principal en suite) y un baño completo más. Al fondo, galería con parrilla y pileta rodeada de césped. Cochera cubierta. Lista para mudarse.',
      ...cerca('A 18 cuadras del centro de Tandil', [ESCUELA('Escuela Primaria N° 14', 450), SUPER('Autoservicio Las Tunitas', 380), COLE(503, 200), PARQUE.concat(1900)]) },
    { fotos: 3, dueno: 520, asesor: JULI, pasos: 5, dias: 34 }),
  P(2, 'Departamento 2 ambientes con balcón en el centro', 'publicada',
    { tipo: 'departamento', operacion: 'alquiler', direccion: 'San Martín 845, 3° B', barrio: 'Centro', precio: 480000, moneda_precio: 'ARS', ambientes: 2, dormitorios: 1, banos: 1, m2_cubiertos: 52, expensas: 65000, antiguedad: 8, amenities: 'balcón, apto mascotas, laundry, calefactor tiro balanceado, agua caliente central', lat: -37.3236, lng: -59.1351, direccion_exacta: false,
      descripcion: 'Dos ambientes luminoso a tres cuadras de la plaza. Living con salida al balcón, cocina integrada con barra, dormitorio con placard y baño completo. Edificio con laundry. Acepta mascotas. Contrato por 3 años, ajuste trimestral.',
      ...cerca('A 3 cuadras del centro de Tandil', [PLAZA.concat(300), SUPER('Supermercado del Centro', 150), COLE(500, 90), HOSPITAL.concat(1300)]) },
    { fotos: 3, dueno: 521, asesor: JULI, pasos: 5, dias: 12 }),
  P(3, 'PH 3 ambientes con patio en Villa Italia', 'reservada',
    { tipo: 'ph', operacion: 'venta', direccion: 'Garibaldi 560', barrio: 'Villa Italia', precio: 98000, moneda_precio: 'USD', ambientes: 3, dormitorios: 2, banos: 1, m2_cubiertos: 85, m2_totales: 120, antiguedad: 60, amenities: 'patio, reciclado, sin expensas, losa radiante, apto crédito hipotecario', lat: -37.3301, lng: -59.1286,
      descripcion: 'PH al frente reciclado a nuevo, con techos altos, pisos de pinotea y patio con baldosas calcáreas. Dos dormitorios, baño moderno y cocina comedor. Sin expensas.',
      ...cerca('A 9 cuadras del centro de Tandil', [ESCUELA('Colegio San José', 350), SUPER('Almacén Villa Italia', 120), COLE(502, 150)]) },
    { fotos: 3, dueno: 522, asesor: VERO, pasos: 5, dias: 3 }),
  P(4, 'Cabaña de piedra con vista a las sierras', 'publicada',
    { tipo: 'casa', operacion: 'alquiler_temporario', direccion: 'Avenida Don Bosco 3900', barrio: 'Don Bosco', precio: 95000, moneda_precio: 'ARS', precio_por: 'noche', ambientes: 3, dormitorios: 2, banos: 1, m2_cubiertos: 70, m2_totales: 900, amenities: 'salamandra, deck, parrilla, wifi, ropa blanca; precio por noche, hasta 5 personas', lat: -37.3489, lng: -59.1302,
      descripcion: 'Cabaña de piedra y madera al pie de las sierras, ideal para escapadas. Salamandra, cocina equipada, dos dormitorios y un deck con vista. Precio por noche para hasta 5 personas; estadía mínima de 2 noches.',
      ...cerca('A 3,1 km del centro de Tandil', [LAGO.concat(1600), ['plaza', 'Reserva Natural Sierra del Tigre', 'Plaza o parque', 2400]]) },
    { fotos: 3, dueno: 523, asesor: JULI, pasos: 4, dias: 50 }),
  P(5, 'Lote de 600 m² en Villa del Lago', 'publicada',
    { tipo: 'lote', operacion: 'venta', direccion: 'Las Lilas 300', barrio: 'Villa del Lago', precio: 42000, moneda_precio: 'USD', m2_totales: 600, amenities: 'todos los servicios, escritura inmediata', lat: -37.3437, lng: -59.1445,
      descripcion: 'Lote de 15 x 40 en barrio parque, a tres cuadras del Lago del Fuerte. Luz, agua y gas en la puerta. Escritura inmediata.',
      ...cerca('A 2,4 km del centro de Tandil', [LAGO.concat(350), ESCUELA('Escuela Primaria N° 24', 900)]) },
    { fotos: 2, dueno: 524, asesor: VERO, pasos: 4, dias: 21 }),
  P(6, 'Monoambiente para estudiantes cerca de la Universidad', 'publicada',
    { tipo: 'departamento', operacion: 'alquiler', direccion: 'Paraje Arroyo Seco 120, 1° A', barrio: 'Campus', precio: 320000, moneda_precio: 'ARS', ambientes: 1, banos: 1, m2_cubiertos: 30, expensas: 30000, antiguedad: 5, amenities: 'amueblado, wifi, calefactor, apto estudiantes', lat: -37.3262, lng: -59.0866,
      descripcion: 'Monoambiente amueblado a dos cuadras del Campus Universitario. Cama, escritorio, kitchenette y baño con ducha. Ideal para estudiantes. Contrato de marzo a diciembre.',
      ...cerca('A 4,3 km del centro de Tandil', [['escuela', 'Campus Universitario UNICEN', 'Escuela', 250], COLE(504, 100)]) },
    { fotos: 3, dueno: 521, asesor: JULI, pasos: 5, dias: 9 }),
  P(7, 'Chalet 3 dormitorios cerca del Golf', 'captacion',
    { tipo: 'casa', operacion: 'venta', direccion: 'Calle del Golf 450', barrio: 'Golf', precio: 210000, moneda_precio: 'USD', ambientes: 5, dormitorios: 3, banos: 2, cocheras: 2, m2_cubiertos: 210, m2_totales: 800, antiguedad: 20, lat: -37.3015, lng: -59.1550,
      descripcion: 'Chalet de dos plantas con techo de tejas, jardín al frente y cochera doble. Comedor amplio, escalera de madera y tres dormitorios arriba.',
      ...cerca('A 3,2 km del centro de Tandil', [['plaza', 'Tandil Golf Club', 'Plaza o parque', 600]]) },
    { fotos: 3, dueno: 520, asesor: VERO, pasos: 1, dias: 2, sinPagina: true }),
  P(8, 'Local comercial de 80 m² sobre calle Rodríguez', 'publicada',
    { tipo: 'local', operacion: 'alquiler', direccion: 'Rodríguez 560', barrio: 'Centro', precio: 900000, moneda_precio: 'ARS', ambientes: 1, banos: 1, m2_cubiertos: 80, antiguedad: 30, amenities: 'vidriera, depósito', lat: -37.3221, lng: -59.1366,
      descripcion: 'Local a la calle en zona comercial, con vidriera de 6 metros, piso de porcellanato, baño y depósito al fondo. Apto todo rubro.',
      ...cerca('A 2 cuadras del centro de Tandil', [PLAZA.concat(220), COLE(500, 60)]) },
    { fotos: 2, dueno: 522, asesor: VERO, pasos: 5, dias: 27 }),
  P(9, 'Departamento 3 ambientes a estrenar', 'tasacion',
    { tipo: 'departamento', operacion: 'venta', direccion: 'Belgrano 1150, 4° A', barrio: 'Centro', precio: 135000, moneda_precio: 'USD', ambientes: 3, dormitorios: 2, banos: 2, cocheras: 1, m2_cubiertos: 78, expensas: 80000, antiguedad: 0, amenities: 'balcón, cochera, a estrenar, losa radiante, apto crédito hipotecario', lat: -37.3195, lng: -59.1310,
      descripcion: 'Tres ambientes a estrenar con balcón y vista a las sierras. Cocina con mesada de cuarzo, dos dormitorios y dos baños. Cochera cubierta.',
      ...cerca('A 5 cuadras del centro de Tandil', [PLAZA.concat(500), SUPER('Supermercado Belgrano', 200)]) },
    { fotos: 3, dueno: 523, asesor: VERO, pasos: 2, dias: 4, sinPagina: true }),
  P(10, 'Casa quinta con parque en Cerro Leones', 'publicada',
    { tipo: 'casa', operacion: 'venta', direccion: 'Ruta 226 km 165', barrio: 'Cerro Leones', precio: 320000, moneda_precio: 'USD', ambientes: 5, dormitorios: 4, banos: 3, cocheras: 2, m2_cubiertos: 260, m2_totales: 5000, antiguedad: 25, amenities: 'pileta, quincho, parque arbolado, galería, calefacción central, pozo de agua', lat: -37.2953, lng: -59.2120,
      descripcion: 'Casa quinta de piedra sobre media hectárea de parque con árboles añosos. Galería, pileta con quincho, cuatro dormitorios y tres baños. A 10 minutos del centro.',
      ...cerca('A 7,6 km del centro de Tandil', []) },
    { fotos: 3, dueno: 524, asesor: VERO, pasos: 5, dias: 60 }),
  P(11, 'Dúplex 3 ambientes con cochera en La Elena', 'cerrada',
    { tipo: 'casa', operacion: 'alquiler', direccion: 'Bolívar 2100', barrio: 'La Elena', precio: 750000, moneda_precio: 'ARS', ambientes: 3, dormitorios: 2, banos: 2, cocheras: 1, m2_cubiertos: 95, antiguedad: 6, lat: -37.3360, lng: -59.1180,
      descripcion: 'Dúplex moderno con cochera, living con escalera, dos dormitorios y patio chico.',
      ...cerca('A 1,8 km del centro de Tandil', [ESCUELA('Escuela Secundaria N° 3', 400)]) },
    { fotos: 2, dueno: 521, asesor: JULI, pasos: 5, dias: 6 }),
  P(12, 'Departamento 1 dormitorio con vista a las sierras', 'pausada',
    { tipo: 'departamento', operacion: 'venta', direccion: 'Avenida Avellaneda 980, 7° C', barrio: 'Centro', precio: 79000, moneda_precio: 'USD', ambientes: 2, dormitorios: 1, banos: 1, m2_cubiertos: 45, expensas: 50000, antiguedad: 12, lat: -37.3260, lng: -59.1400,
      descripcion: 'Dos ambientes con ventanal y vista abierta a las sierras. El dueño la pausó hasta fin de mes.',
      ...cerca('A 7 cuadras del centro de Tandil', [PARQUE.concat(600)]) },
    { fotos: 2, dueno: 522, asesor: JULI, pasos: 5, dias: 10 }),
  P(13, 'Casa familiar 3 dormitorios en Palermo', 'publicada',
    { tipo: 'casa', operacion: 'alquiler', direccion: 'Darragueira 1430', barrio: 'Palermo', precio: 850000, moneda_precio: 'ARS', ambientes: 4, dormitorios: 3, banos: 1, cocheras: 1, m2_cubiertos: 110, m2_totales: 300, antiguedad: 35, amenities: 'patio, parrilla, apto mascotas, calefactores a gas', lat: -37.3140, lng: -59.1450,
      descripcion: 'Casa de una planta con jardín al frente, cocina comedor amplia, tres dormitorios y patio con parrilla. Ideal familia. Acepta mascotas.',
      ...cerca('A 13 cuadras del centro de Tandil', [ESCUELA('Escuela Primaria N° 9', 300), SUPER('Autoservicio Palermo', 250), COLE(501, 120)]) },
    { fotos: 3, dueno: 520, asesor: JULI, pasos: 5, dias: 16 }),
];

/** Lo que el agente sabe de la inmobiliaria (se suma a sus instrucciones). */
export const INFO = `Lo que tenés que saber de Brezo Propiedades:
- Oficina: Pinto 742, Tandil. Atendemos de lunes a viernes de 9 a 13 y de 16 a 19:30, y los sábados de 10 a 13.
- Equipo: Verónica Sosa (dueña, tasaciones y ventas grandes), Julieta Ramos (asesora: alquileres, visitas y temporarios) y Pablo Ibarra (administración: contratos y cobros).
- Visitas: las acompaña una asesora. Se coordinan en el horario de atención; los sábados a la mañana también.
- Alquileres: contrato por 3 años con ajuste trimestral. Se pide garantía propietaria (puede ser de otra ciudad de la provincia de Buenos Aires) o seguro de caución, DNI y recibos de sueldo de los últimos 3 meses. Honorarios: un mes de alquiler más IVA, que paga el inquilino.
- Ventas: honorarios del 3% para cada parte. Las propiedades "apto crédito" sirven para crédito hipotecario; te ayudamos con la documentación del banco.
- Tasaciones: sin cargo, en 48 horas desde la visita.
- Alquiler temporario (la cabaña de Don Bosco): seña del 30% para reservar, mínimo 2 noches, mascotas chicas o medianas sí.
- Mascotas: depende de cada propiedad (está en sus datos); si no figura, decí que lo consultás con el dueño.`;

const PASOS = ['Tasación', 'Fotos', 'Documentación (título y planos)', 'Publicada en portales', 'Cartel'];

// ── El embudo (oportunidades) ───────────────────────────────────────────────
// [k, contacto, título, etapa, semáforo, necesidad, campos, problema, próximo paso, [días, hora] del paso, días en la etapa, asignada, canal]
const OPORTUNIDADES = [
  [600, 500, 'Busca alquilar · Lucía Fernández', 'visita', 'verde', 'alquiler', { zona: 'Centro', presupuesto: 'hasta $ 500.000', ambientes: '2' }, 'Se muda por trabajo el mes que viene, tiene un gato', 'Visita al depto de San Martín', [habil(1), '11:00'], 0, JULI, 'whatsapp'],
  [601, 501, 'Busca comprar · Martín Gómez', 'interesado', 'verde', 'compra', { zona: 'Las Tunitas o Golf', presupuesto: 'hasta USD 200.000', ambientes: '4' }, 'Familia con dos chicos, quiere jardín', 'Coordinar visita a la casa de Los Fresnos', [0, '18:00'], 1, JULI, 'whatsapp'],
  [602, 502, 'Alquiler temporario · Rocío Benítez', 'oferta', 'verde', 'alquiler', { zona: 'Sierras', presupuesto: 'hasta $ 100.000 por noche' }, 'Fin de semana largo, 4 personas', 'Mandarle el link de la seña', [0, '13:00'], 1, JULI, 'whatsapp'],
  [603, 503, 'Quiere vender · Hernán Castro', 'contactado', 'verde', 'tasacion', { zona: 'Centro' }, 'Se muda a Mar del Plata y vende su depto', 'Tasación en Belgrano 1150', [habil(2), '10:00'], 2, VERO, 'whatsapp'],
  [604, 504, 'Busca comprar · Sofía Mansilla', 'seguimiento', 'amarillo', 'compra', { zona: 'Villa Italia o Centro', presupuesto: 'USD 90.000 a 110.000', ambientes: '3' }, 'El PH que le gustó está reservado', 'Mandarle el depto a estrenar de Belgrano', [-1, '12:00'], 4, JULI, 'instagram'],
  [605, 505, 'Busca alquilar · Nicolás Paz', 'interesado', 'verde', 'alquiler', { zona: 'Cerca de la Universidad', presupuesto: 'hasta $ 350.000', ambientes: '1' }, 'Estudiante de Ingeniería, entra en marzo', 'Pasarle los requisitos de la garantía', [0, '16:30'], 1, JULI, 'instagram'],
  [606, 506, 'Busca alquilar local · Camila Rossi', 'nuevo', null, 'alquiler', { zona: 'Centro', presupuesto: 'hasta $ 1.000.000' }, null, null, null, 0, null, 'instagram'],
  [607, 507, 'Busca comprar · Diego Albornoz', 'oferta', 'verde', 'compra', { zona: 'Afueras', presupuesto: 'hasta USD 330.000' }, 'Hizo una oferta por la quinta de Cerro Leones', 'Respuesta del dueño a la oferta', [habil(1), '12:00'], 3, VERO, 'referido'],
  [608, 508, 'Busca alquilar · Mariela Quinteros', 'visita', 'verde', 'alquiler', { zona: 'Palermo o Centro', presupuesto: 'hasta $ 900.000', ambientes: '4' }, 'Viene con tres chicos y un perro', 'Visita a la casa de Darragueira', [hasta(6), '11:00'], 2, JULI, 'landing'],
  [609, 509, 'Busca comprar lote · Federico Luna', 'seguimiento', 'rojo', 'compra', { zona: 'Villa del Lago', presupuesto: 'USD 40.000' }, 'Está esperando la venta de un auto', 'Llamarlo para ver si ya vendió', [-3, '10:00'], 9, VERO, 'whatsapp'],
  [610, 513, 'Busca alquilar · Tomás Acosta', 'contactado', 'verde', 'alquiler', { zona: 'Centro', presupuesto: 'hasta $ 450.000', ambientes: '2' }, null, 'Mandarle opciones de 2 ambientes', [0, '12:00'], 2, JULI, 'whatsapp'],
  [611, 514, 'Pide tasación · Valeria Núñez', 'nuevo', null, 'tasacion', { zona: 'La Elena' }, null, null, null, 1, null, 'landing'],
  // Cerradas y descartadas (para Reportes)
  [612, 510, 'Alquiló · Gabriela Torres', 'cerrada', 'verde', 'alquiler', { zona: 'La Elena', ambientes: '3' }, null, null, null, 6, JULI, 'directo'],
  [613, 511, 'Compró · Ignacio Vidal', 'cerrada', 'verde', 'compra', { zona: 'Villa Italia' }, null, null, null, 18, VERO, 'whatsapp'],
  [614, 512, 'Busca alquilar · Paula Herrera', 'descartada', 'rojo', 'alquiler', { zona: 'Centro' }, null, null, null, 14, JULI, 'instagram'],
  [615, 515, 'Vendió · Andrés Molina', 'cerrada', 'verde', 'venta', { zona: 'Centro' }, null, null, null, 25, VERO, 'referido'],
];
const COMISION = { 612: [750000, 'ARS'], 613: [2940, 'USD'], 615: [3600, 'USD'], 607: [9600, 'USD'], 602: [190000, 'ARS'] };
const MOTIVO = { 614: 'Consiguió algo por su cuenta' };
const RECORRIDO = ['nuevo', 'contactado', 'interesado', 'visita', 'seguimiento', 'oferta'];
function recorrido(etapa) {
  if (etapa === 'cerrada') return [...RECORRIDO, 'cerrada'];
  if (etapa === 'descartada') return [...RECORRIDO.slice(0, 3), 'descartada'];
  return RECORRIDO.slice(0, RECORRIDO.indexOf(etapa) + 1);
}

// ── Charlas: lo que ya atendió el agente (y el equipo) ─────────────────────
// [contacto, canal, asignada, [hace minutos, quién, texto]...]
const CHARLAS = [
  [500, 'whatsapp', JULI, [
    [55, 'in', 'Hola! Vi en Instagram un depto de 2 ambientes en el centro. ¿Sigue disponible?'],
    [54, 'bot', '¡Hola Lucía! Sí, sigue disponible: es el 2 ambientes de San Martín al 800, a 3 cuadras de la plaza. Tiene balcón, cocina integrada y 52 m². El alquiler es de $ 480.000 por mes más $ 65.000 de expensas. ¿Te gustaría verlo?'],
    [50, 'in', 'Sí! Tengo un gato, ¿lo aceptan?'],
    [49, 'bot', 'Sí, el edificio acepta mascotas 🐱. ¿Qué día te queda bien para la visita? Tenemos lugar mañana a la mañana o a la tarde.'],
    [45, 'in', 'Mañana a las 11 me viene perfecto'],
    [44, 'bot', '¡Listo! Te agendé la visita para mañana a las 11:00 en San Martín 845. Te va a recibir Julieta, de nuestro equipo. Cualquier cosa, escribime por acá.'],
    [40, 'in', 'Genial, gracias!!'],
  ]],
  [501, 'whatsapp', JULI, [
    [180, 'in', 'Buenas tardes. Estoy buscando una casa para comprar, con jardín, de 3 dormitorios. Presupuesto hasta 200 mil dólares'],
    [179, 'bot', '¡Hola Martín! Tenemos dos que te pueden interesar: una casa de 4 ambientes con pileta en Las Tunitas (USD 185.000, 3 dormitorios, 520 m² de terreno) y un chalet de 3 dormitorios cerca del Golf que estamos por publicar. ¿Te paso fotos de la de Las Tunitas?'],
    [170, 'in', 'Sí, pasame por favor'],
    [169, 'bot', 'Te dejo el aviso con todas las fotos y los datos: está a 450 metros de una escuela y a 200 de la parada del 503. ¿Querés coordinar una visita?'],
    [8, 'in', '¿Se puede ver el sábado a la mañana? Iríamos con mi señora y los chicos'],
  ]],
  [502, 'whatsapp', JULI, [
    [1500, 'in', 'Hola, ¿la cabaña de las sierras está libre para el fin de semana largo? Seríamos 4'],
    [1499, 'bot', '¡Hola Rocío! Para esas fechas la cabaña está libre. Son $ 95.000 por noche para hasta 5 personas, con un mínimo de 2 noches. ¿Querés que te la reserve?'],
    [1490, 'in', '¿Se puede llevar perro?'],
    [1489, 'bot', 'Eso te lo confirma Julieta, de nuestro equipo, que lleva la cabaña. Ya le pasé tu consulta y te escribe en un rato.'],
    [1400, JULI, '¡Hola Rocío! Soy Julieta. Sí, se aceptan mascotas chicas o medianas. Para reservar se deja una seña del 30%. ¿Te mando los datos?'],
    [1395, 'in', 'Dale, mandame así lo confirmo hoy'],
  ]],
  [503, 'whatsapp', VERO, [
    [3000, 'in', 'Hola, quiero vender mi departamento porque me mudo. ¿Hacen tasaciones?'],
    [2999, 'bot', '¡Hola Hernán! Sí, hacemos tasaciones sin cargo. ¿Dónde está el departamento y cuántos ambientes tiene?'],
    [2990, 'in', 'Belgrano 1150, 3 ambientes, a estrenar. Nunca lo habité'],
    [2900, VERO, 'Hola Hernán, soy Verónica. Te propongo pasar el jueves a las 10 a verlo y te llevo la tasación en 48 horas. ¿Te sirve?'],
    [2880, 'in', 'Perfecto, el jueves a las 10 te espero'],
  ]],
  [504, 'instagram', JULI, [
    [6000, 'in', 'Hola! ¿El PH de Villa Italia sigue en venta?'],
    [5999, 'bot', '¡Hola Sofía! Ese PH ya está reservado, lo siento. Si buscás algo parecido, tenemos un departamento de 3 ambientes a estrenar en Belgrano al 1100 con balcón y cochera. ¿Te cuento más?'],
    [5990, 'in', 'Sí, ¿cuánto sale?'],
    [5989, 'bot', 'Está USD 135.000 y es apto crédito. Te escribe Julieta con fotos y para coordinar una visita.'],
  ]],
  [505, 'instagram', JULI, [
    [140, 'in', 'Hola, busco un monoambiente cerca de la facu para marzo'],
    [139, 'bot', '¡Hola Nicolás! Tenemos un monoambiente amueblado a 2 cuadras del Campus, en Paraje Arroyo Seco. $ 320.000 por mes más $ 30.000 de expensas, contrato de marzo a diciembre. ¿Te paso los requisitos?'],
    [130, 'in', 'Sí porfa. Mis viejos pueden ser garantes, viven en Azul'],
    [129, 'bot', 'Perfecto. Se pide garantía propietaria (puede ser de otra ciudad de la provincia) o seguro de caución, DNI y un recibo de sueldo del garante. Julieta te escribe hoy para avanzar 😊'],
  ]],
  [506, 'instagram', null, [
    [12, 'in', 'Hola, ¿el local de calle Rodríguez se puede alquilar para una cafetería?'],
    [11, 'bot', '¡Hola Camila! Sí, el local es apto todo rubro: tiene 80 m², vidriera de 6 metros, baño y depósito. El alquiler es de $ 900.000 por mes. ¿Querés verlo esta semana?'],
    [3, 'in', '¿Tiene salida de gas? Necesito para la cocina'],
  ]],
];

/** Todo lo que va a la base, ya armado. */
export function filas(ws, { cuentas }) {
  const contactoDe = (k) => ID(k);
  const contacts = CONTACTOS.map(([k, name, phone, email, source, dias]) => ({
    id: ID(k),
    workspace_id: ws,
    name,
    phone,
    email,
    source,
    ciudad: CIUDAD,
    module_key: 'sales',
    // Todas las filas con las mismas columnas (la tanda manda null en las que faltan)
    instagram: INSTAGRAM[k] ?? null,
    custom_fields: INSTAGRAM[k] ? { instagram_psid: INSTAGRAM[k] } : {},
    created_at: haceDias(dias),
    last_contacted_at: haceDias(Math.max(0, dias - 1)),
  }));

  const projects = PROPIEDADES.map((p) => {
    const { k, nombre, etapa, datos, dueno, asesor, pasos, dias, sinPagina } = p;
    const rubro = { ...datos, localidad: CIUDAD, en_pagina: !sinPagina && ['publicada', 'reservada'].includes(etapa), direccion_exacta: datos.direccion_exacta ?? false };
    rubro.ubicacion_de = textoParaUbicar(rubro, CIUDAD);
    const comision = datos.operacion === 'venta' ? Math.round(datos.precio * 0.03) : datos.operacion === 'alquiler' ? datos.precio : null;
    return {
      id: ID_PROPIEDAD(k),
      workspace_id: ws,
      name: nombre,
      stage: etapa,
      contact_id: contactoDe(dueno),
      client_name: CONTACTOS.find((c) => c[0] === dueno)[1],
      rubro_data: rubro,
      entregables: PASOS.map((texto, i) => ({ id: `e${i + 1}`, texto, hecho: i < pasos })),
      assigned_to: asesor,
      monto: comision,
      moneda: datos.moneda_precio === 'USD' ? 'USD' : 'ARS',
      share_enabled: k <= 2,
      share_token: k <= 2 ? `demo-brezo-${k}` : null,
      created_at: haceDias(dias + 10),
      etapa_cambiada_at: haceDias(dias),
      terminado_at: etapa === 'cerrada' ? haceDias(dias) : null,
    };
  });

  const leads = OPORTUNIDADES.map(([k, c, title, stage, semaforo, necesidad, campos, problema, paso, cuando, dias, asignada, canal]) => {
    const contacto = CONTACTOS.find((x) => x[0] === c);
    const cerrada = ['cerrada', 'descartada'].includes(stage);
    return {
      id: ID(k),
      workspace_id: ws,
      contact_id: ID(c),
      title,
      stage,
      semaforo,
      necesidad,
      campos,
      problema,
      proxima_accion: paso,
      proxima_accion_at: cuando ? a(cuando[0], cuando[1]) : null,
      channel: canal,
      assigned_to: asignada,
      etapa_cambiada_at: haceDias(dias),
      cerrada_at: cerrada ? haceDias(dias) : null,
      motivo_descarte: MOTIVO[k] ?? null,
      monto: COMISION[k]?.[0] ?? null,
      moneda: COMISION[k]?.[1] ?? (necesidad === 'compra' || necesidad === 'venta' ? 'USD' : 'ARS'),
      contact_name: contacto[1],
      contact_phone: contacto[2],
      created_at: haceDias(dias + 3),
    };
  });

  // Historial de etapas, repartido en el tiempo
  const autor = (asignada) => (asignada === VERO ? 'Verónica Sosa' : 'Julieta Ramos');
  const actividad = OPORTUNIDADES.flatMap(([k, , , stage, , , , , , , dias, asignada]) => {
    const pasos = recorrido(stage);
    const inicio = dias + 3;
    const cada = pasos.length > 1 ? 3 / (pasos.length - 1) : 0;
    return [
      { workspace_id: ws, lead_id: ID(k), tipo: 'oportunidad_creada', detalle: { etapa: 'nuevo' }, autor_nombre: autor(asignada), created_at: haceDias(inicio) },
      ...pasos.slice(1).map((paso, i) => ({ workspace_id: ws, lead_id: ID(k), tipo: 'etapa', detalle: { de: pasos[i], a: paso }, autor_nombre: autor(asignada), created_at: hace(Math.round((inicio - cada * (i + 1)) * 24 * 60)) })),
    ];
  });

  // Visitas y tasaciones (reuniones)
  const r = (k, contacto, lead, titulo, dia, hora, min, estado, origen, quien) => ({ id: ID(k), workspace_id: ws, contact_id: ID(contacto), lead_id: ID(lead), titulo, inicio: a(dia, hora), fin: mas(a(dia, hora), min), estado, origen, creada_por: quien });
  const reuniones = [
    r(700, 500, 600, 'Visita · Depto San Martín 845', habil(1), '11:00', 45, 'agendada', 'bot', JULI),
    r(701, 503, 603, 'Tasación · Belgrano 1150', habil(2), '10:00', 50, 'agendada', 'charla', VERO),
    r(702, 508, 608, 'Visita · Casa de Darragueira 1430', hasta(6), '11:00', 45, 'agendada', 'manual', JULI),
    r(703, 507, 607, 'Segunda visita · Quinta de Cerro Leones', 0, '17:00', 50, 'agendada', 'manual', VERO),
    r(704, 510, 612, 'Visita · Dúplex de Bolívar 2100', -9, '10:00', 30, 'hecha', 'manual', JULI),
    r(705, 511, 613, 'Visita · PH de Garibaldi 560', -22, '18:00', 40, 'hecha', 'manual', VERO),
  ];

  const t = (k, title, dia, hora, priority, quien, extra = {}) => ({ id: ID(k), workspace_id: ws, title, due_date: a(dia, hora), status: 'pendiente', priority, assigned_to: quien, created_by: quien, created_at: haceDias(Math.max(1, -dia + 2)), ...extra });
  const tasks = [
    t(800, 'Mandarle a Sofía el depto a estrenar de Belgrano', -1, '12:00', 'alta', JULI, { contact_id: ID(504), lead_id: ID(604), project_id: ID_PROPIEDAD(9) }),
    t(801, 'Llamar a Federico por el lote de Villa del Lago', -3, '10:00', 'media', VERO, { contact_id: ID(509), lead_id: ID(609), project_id: ID_PROPIEDAD(5) }),
    t(802, 'Renovar los avisos en los portales', 0, '10:00', 'media', PABLO),
    t(803, 'Mandarle a Rocío el link de la seña de la cabaña', 0, '13:00', 'alta', JULI, { contact_id: ID(502), lead_id: ID(602), project_id: ID_PROPIEDAD(4) }),
    t(804, 'Pedirle a Susana los planos del departamento de Belgrano', habil(1), '16:00', 'media', PABLO, { contact_id: ID(523), project_id: ID_PROPIEDAD(9) }),
    t(805, 'Sacar fotos del chalet del Golf', habil(2), '15:00', 'baja', VERO, { contact_id: ID(520), project_id: ID_PROPIEDAD(7) }),
    t(806, 'Firmar el contrato del dúplex con Gabriela', -6, '11:00', 'alta', PABLO, { contact_id: ID(510), lead_id: ID(612), project_id: ID_PROPIEDAD(11), status: 'hecho', completed_at: haceDias(6), completed_by: PABLO }),
  ];

  // Charlas (cuentas de prueba): los mensajes en orden
  const mensajes = CHARLAS.flatMap(([c, canal, , msgs], i) => {
    const contacto = CONTACTOS.find((x) => x[0] === c);
    const ref = canal === 'instagram' ? `ig:${INSTAGRAM[c]}` : contacto[2];
    return mensajesDeCharla({ n: N, ws, cuenta: cuentas[canal], ref, contactoId: ID(c), perfil: contacto[1], mensajes: msgs, base: 2000 + i * 20 });
  });
  const asignaciones = CHARLAS.map(([c, canal, quien]) => ({ ref: canal === 'instagram' ? `ig:${INSTAGRAM[c]}` : CONTACTOS.find((x) => x[0] === c)[2], cuenta: cuentas[canal].clave, quien }));

  return { tablas: { contacts, projects, leads, actividad, reuniones, tasks, mensajes }, asignaciones };
}

/** Las fotos de cada propiedad: [id de la propiedad, archivo local] en orden. */
export const fotosDe = (p) => Array.from({ length: p.fotos }, (_, i) => `inmobiliaria/p${String(p.k).padStart(2, '0')}-${i + 1}.jpg`);
