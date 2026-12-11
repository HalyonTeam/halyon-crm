/**
 * Pipo según el rubro (Bloque 16 de la etapa 5): qué se practica en el
 * Laboratorio de Pipo, qué preguntas sugiere su pantalla de inicio y qué
 * pestañas del Laboratorio ve cada persona. La API decide lo mismo (y lo
 * cumple): esto es para mostrar.
 */
import type { Accesos, PracticaPipo, TipoNegocio } from '@/lib/crm-api';

export interface EmpresaPipo {
  plantillas?: string[] | null;
  tipo?: TipoNegocio | null;
  /** CV-170: tiene Pedidos prendido. */
  pedidos?: boolean;
}

export interface RubrosPipo {
  ventas: boolean;
  inmobiliaria: boolean;
  turnos: boolean;
  tipo: TipoNegocio;
}

export function rubrosDe(e: EmpresaPipo): RubrosPipo {
  const ps = e.plantillas?.length ? e.plantillas : ['ventas'];
  return { ventas: ps.includes('ventas'), inmobiliaria: ps.includes('inmobiliaria'), turnos: ps.includes('turnos'), tipo: e.tipo ?? 'servicios' };
}

/** Cómo se presenta cada práctica en pantalla. */
export const PRACTICAS: Record<PracticaPipo, { nombre: string; quien: string; semaforo: boolean }> = {
  ventas: { nombre: 'Ventas', quien: 'un posible cliente que consulta por lo que vendés', semaforo: true },
  inmobiliaria: { nombre: 'Inmobiliaria', quien: 'alguien que quiere comprar, alquilar, vender o tasar', semaforo: true },
  servicios: { nombre: 'Turnos', quien: 'un cliente que quiere sacar un turno', semaforo: false },
  clases: { nombre: 'Clases', quien: 'alguien que quiere anotarse a una clase', semaforo: false },
  gastronomia: { nombre: 'Reservas', quien: 'alguien que quiere reservar una mesa', semaforo: false },
};

/** Las prácticas de la empresa: una por rubro; con turnos, la de su tipo (igual que la API). */
export function practicasDe(e: EmpresaPipo): PracticaPipo[] {
  const r = rubrosDe(e);
  const out: PracticaPipo[] = [];
  if (r.ventas) out.push('ventas');
  if (r.inmobiliaria) out.push('inmobiliaria');
  if (r.turnos) out.push(r.tipo);
  return out.length ? out : ['ventas'];
}

/** Lo que dice la práctica antes de empezar. */
export function textoPractica(p: PracticaPipo): string {
  const x = PRACTICAS[p];
  return `La IA hace de ${x.quien} y te escribe por WhatsApp. Respondé como lo harías de verdad y, cuando quieras, pedí que te corrija: te dice qué salió bien, qué mejorar y qué te faltó averiguar${x.semaforo ? ', y qué semáforo le pondrías' : ''}.`;
}

const ve = (accesos: Accesos | null | undefined, s: keyof Accesos) => !accesos || accesos[s] !== 'no';

/**
 * Preguntas que Pipo sugiere en su pantalla de inicio según el rubro (y lo
 * que la persona ve). Las que terminan en "…" se completan a mano.
 */
export function sugerenciasDelRubro(e: EmpresaPipo, accesos?: Accesos | null): string[] {
  const r = rubrosDe(e);
  const out: string[] = [];
  if (r.turnos && ve(accesos, 'turnos')) {
    if (r.tipo === 'clases') out.push('¿Cómo vienen las clases de hoy?', '¿En qué clases queda lugar esta semana?', '¿Qué alumnos hace rato que no vienen?');
    else if (r.tipo === 'gastronomia') out.push('¿Qué reservas tengo hoy?', '¿Hay mesa para 4 el sábado a la noche?', '¿Qué clientes hace rato que no vienen?');
    else out.push('¿Qué turnos tengo hoy?', '¿Qué huecos libres me quedan esta semana?', '¿Quiénes hace rato que no vienen?');
  }
  if (r.inmobiliaria) {
    if (ve(accesos, 'proyectos')) out.push('¿Qué departamentos tengo para alquilar?');
    if (ve(accesos, 'proyectos') && ve(accesos, 'embudo')) out.push('¿A quién le ofrezco la propiedad de …?');
    out.push('Un cliente pregunta si "sigue disponible". ¿Qué le contesto?');
  }
  if (r.ventas) {
    if (ve(accesos, 'embudo')) out.push('¿Qué oportunidades muevo primero hoy?');
    out.push('Un cliente me dijo "lo voy a pensar". ¿Qué le contesto?');
  }
  return out;
}

// ─── Laboratorio de Pipo ─────────────────────────────────────────────────────

export type PestanaLab = 'practicar' | 'instrucciones' | 'agente';

/**
 * 04/10 (Maxi: "cómo responde tiene que tener más preponderancia, es lo que
 * más necesita el cliente"): para dueños y administradores, "Cómo responde"
 * va primero y se abre solo; ahí mismo se prueba el agente (la pestaña vieja
 * "Probar el agente" lleva ahí). Practicar charlas queda al final.
 */
export const PESTANAS_LAB: { id: PestanaLab; nombre: string; gestion: boolean }[] = [
  { id: 'instrucciones', nombre: 'Cómo responde', gestion: true },
  { id: 'agente', nombre: 'Prueba automática', gestion: true },
  { id: 'practicar', nombre: 'Practicar charlas', gestion: false },
];

/** Practicar es para todos; lo del agente, solo dueños y administradores. */
export const pestanasLab = (gestion: boolean) => PESTANAS_LAB.filter((p) => gestion || !p.gestion);

/** La pestaña que se abre (con los nombres viejos y lo que la persona puede ver). */
export function pestanaLab(pedida: string | null, gestion: boolean): PestanaLab {
  const alias: Record<string, PestanaLab> = { practica: 'practicar', bot: 'instrucciones', probar: 'instrucciones', saludo: 'instrucciones', correcciones: 'instrucciones', laboratorio: 'agente' };
  const id = (pedida && (alias[pedida] ?? pedida)) as PestanaLab;
  const visibles = pestanasLab(gestion);
  return visibles.some((p) => p.id === id) ? id : visibles[0]!.id;
}

/** Un primer mensaje de ejemplo para "Probar el agente", según el rubro. */
export function ejemploCliente(e: EmpresaPipo): string {
  const p = practicasDe(e)[0];
  return {
    ventas: 'Ej: Hola, ¿cuánto sale?',
    inmobiliaria: 'Ej: Hola, ¿sigue disponible el depto del centro?',
    servicios: 'Ej: Hola, ¿tenés turno para el jueves?',
    clases: 'Ej: Hola, ¿queda lugar en la clase de hoy?',
    gastronomia: 'Ej: Hola, ¿tienen mesa para 4 el sábado?',
  }[p];
}

/** A7: el ejemplo de una tarea, según el rubro (antes, "Mandarle ejemplos de webs a Sofía" en todos). */
export function ejemploTarea(e: EmpresaPipo): string {
  return {
    ventas: 'Llamar a Sofía por el presupuesto',
    inmobiliaria: 'Coordinar la visita con Sofía',
    servicios: 'Confirmarle el turno a Sofía',
    clases: 'Avisarle a Sofía el horario nuevo',
    gastronomia: 'Pedir la seña de la reserva del sábado',
  }[practicasDe(e)[0]!];
}

/** A7: el ejemplo del próximo paso de una oportunidad (o consulta), según el rubro. */
export function ejemploProximoPaso(e: EmpresaPipo): string {
  return rubrosDe(e).inmobiliaria && !rubrosDe(e).ventas ? 'Coordinar la visita' : 'Mandarle el presupuesto';
}

/** A24: qué datos encuentra Pipo en las charlas, como ejemplo según el rubro. */
export function ejemploDatosDetectados(e: EmpresaPipo): string {
  const r = rubrosDe(e);
  if (r.ventas) return 'ciudad, rubro, presupuesto…';
  if (r.inmobiliaria) return 'zona, presupuesto, qué busca…';
  return 'ciudad, cuándo puede venir, qué necesita…';
}

/**
 * L3: los ejemplos del primer ingreso, según el rubro elegido en el alta (un
 * consultorio de nutrición no lee "Corte de pelo"). Sin rubro, uno neutro.
 */
export function ejemplosPrimerIngreso({ rubro, tipo, inmobiliaria }: { rubro?: string | null; tipo: 'ventas' | 'servicios' | 'clases' | 'gastronomia'; inmobiliaria?: boolean }): { servicio: string; descripcion: string } {
  if (tipo === 'gastronomia' || rubro === 'restaurante') return { servicio: 'Ej: Cena', descripcion: 'Ej: bodegón con cocina casera en el centro' };
  if (tipo === 'clases') return { servicio: rubro === 'gimnasio' ? 'Ej: Clase de funcional' : 'Ej: Yoga para principiantes', descripcion: rubro === 'gimnasio' ? 'Ej: gimnasio con clases de funcional y spinning' : 'Ej: yoga y pilates para todas las edades' };
  if (tipo === 'servicios') {
    if (rubro === 'salud') return { servicio: 'Ej: Primera consulta', descripcion: 'Ej: consultorio de nutrición en el centro' };
    if (rubro === 'estetica') return { servicio: 'Ej: Corte de pelo', descripcion: 'Ej: peluquería y uñas en el centro' };
    if (rubro === 'gimnasio') return { servicio: 'Ej: Clase de funcional', descripcion: 'Ej: entrenamiento personalizado' };
    return { servicio: 'Ej: Primera consulta', descripcion: 'Ej: lo que hacés y dónde, en una frase' };
  }
  if (inmobiliaria || rubro === 'inmobiliaria') return { servicio: 'Ej: Tasación', descripcion: 'Ej: venta y alquiler de propiedades en Tandil' };
  return { servicio: 'Ej: Envío a domicilio', descripcion: 'Ej: venta de ropa de mujer en el centro' };
}

/** Mensajes típicos de un cliente para probar el agente con un toque, según el rubro. */
export function mensajesDeEjemplo(e: EmpresaPipo): string[] {
  return {
    ventas: ['Hola, ¿cuánto sale?', '¿Me hacen descuento si pago en efectivo?', 'Lo voy a pensar'],
    inmobiliaria: ['Hola, ¿sigue disponible el depto del centro?', '¿Aceptan mascotas?', '¿Lo puedo ir a ver el sábado?'],
    servicios: ['Hola, ¿tenés turno para el jueves?', '¿Cuánto sale?', 'Necesito cancelar mi turno'],
    clases: ['Hola, ¿queda lugar en la clase de hoy?', '¿Cuánto sale el mes?', 'Es mi primera vez, ¿qué tengo que llevar?'],
    gastronomia: ['Hola, ¿tienen mesa para 4 el sábado?', '¿Tienen opciones sin TACC?', '¿Puedo llevar una torta de cumpleaños?'],
  }[practicasDe(e)[0]!];
}
