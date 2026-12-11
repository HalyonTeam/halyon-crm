/**
 * El inicio de Pipo según la pantalla (P2, Bloque 17): qué dice y qué
 * preguntas sugiere en Embudo, Chats, Correo, un contacto, Productos,
 * Propiedades, Turnos y Reportes. En Hoy (y el resto) sigue el inicio de
 * siempre, con lo que pasa en el día. Es solo lo que se muestra: la API decide
 * lo que Pipo puede hacer (y valida la pantalla contra el rol).
 */
import type { Accesos, PantallaPipo } from '@/lib/crm-api';
import type { AccionRapida } from './pipo-contexto';
import { rubrosDe, sugerenciasDelRubro, type EmpresaPipo } from './pipo-rubro';

export const QUE_PODES = '¿Qué podés hacer?';

export interface InicioPantalla {
  /** Lo que dice debajo del saludo. */
  texto: string;
  /** Botones de acción rápida (Chats y Correo, sobre la charla o el mail abierto). */
  rapidas: { id: AccionRapida; texto: string; ayuda: string }[];
  /** Preguntas sugeridas (la última, "¿Qué podés hacer?"). */
  sugerencias: string[];
}

interface Opciones {
  empresa: EmpresaPipo;
  accesos?: Accesos | null;
  /** Dueña o administración. */
  gestion: boolean;
  /** La charla o el mail abierto (Chats y Correo). */
  charla?: { nombre: string; canal: string } | null;
  textos?: { oportunidad: string; oportunidades: string; contacto: string; embudo: string };
}

const ve = (accesos: Accesos | null | undefined, s: keyof Accesos) => !accesos || accesos[s] !== 'no';
const edita = (accesos: Accesos | null | undefined, s: keyof Accesos) => !accesos || accesos[s] === 'editar';

/** El inicio de esa pantalla, o null si va el de siempre (Hoy). */
export function inicioDePantalla(pantalla: PantallaPipo, o: Opciones): InicioPantalla | null {
  const r = rubrosDe(o.empresa);
  const vende = r.ventas || r.inmobiliaria;
  const opos = (o.textos?.oportunidades ?? 'Oportunidades').toLowerCase();
  const cita = r.inmobiliaria && !r.ventas ? 'una visita' : 'una reunión';
  // CV-67: "Reservale una mesa", "Anotalo en una clase" o "Dale un turno"
  const darTurno = r.tipo === 'gastronomia' ? 'Reservale una mesa' : r.tipo === 'clases' ? 'Anotalo en una clase' : 'Dale un turno';
  const fin = (xs: (string | false | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].slice(0, 4).concat(QUE_PODES);
  switch (pantalla) {
    case 'embudo':
      if (!vende || !ve(o.accesos, 'embudo')) return null;
      return {
        texto: `Te ayudo con el ${o.textos?.embudo ?? 'Embudo'}: cómo viene, qué está trabado y qué mover primero.`,
        rapidas: [],
        sugerencias: fin(['¿Cómo viene el embudo?', `¿Qué ${opos} están trabadas?`, '¿Qué muevo primero hoy?', edita(o.accesos, 'embudo') && `Poné el próximo paso de una de las ${opos} trabadas`]),
      };
    case 'chats':
    case 'correo': {
      const mail = pantalla === 'correo';
      if (!o.charla) {
        return {
          texto: mail ? 'Abrí un mail y te lo resumo o te propongo la respuesta.' : 'Abrí una charla y trabajo sobre ella: qué le contestás, qué te falta preguntar y un resumen.',
          rapidas: [],
          sugerencias: fin([!mail && '¿A quién le respondo primero?']),
        };
      }
      const escribe = edita(o.accesos, 'charlas');
      const rapidas: InicioPantalla['rapidas'] = mail
        ? [
            { id: 'resumen', texto: 'Resumime el hilo', ayuda: 'Qué pidió, qué se habló y qué falta' },
            ...(escribe ? [{ id: 'contestar' as const, texto: 'Proponé la respuesta del mail', ayuda: 'Te la dejo lista para revisar; no se manda sola' }] : []),
          ]
        : [
            ...(escribe ? [{ id: 'contestar' as const, texto: '¿Qué le contesto?', ayuda: 'Te dejo la respuesta lista para pasar al cuadro' }] : []),
            { id: 'falta', texto: '¿Qué me falta preguntar?', ayuda: 'Lo que falta saber para avanzar' },
            // CV-24: tres que no se pisan. Lo que se sabe de la persona (todas sus charlas) está en la ficha de la derecha
            { id: 'resumen', texto: '¿De qué se habló acá?', ayuda: 'El resumen de esta charla: qué pidió y qué sigue' },
          ];
      return {
        texto: mail ? `Trabajo sobre el mail de ${o.charla.nombre}.` : `Trabajo sobre la charla con ${o.charla.nombre}.`,
        rapidas,
        sugerencias: fin([
          vende && edita(o.accesos, 'embudo') && 'Poné el próximo paso',
          r.turnos && edita(o.accesos, 'turnos') && darTurno,
          vende && edita(o.accesos, 'agenda') && `Agendale ${cita}`,
          edita(o.accesos, 'tareas') && 'Anotame una tarea para escribirle mañana',
        ]),
      };
    }
    case 'contacto':
      return {
        texto: `Te ayudo con este ${(o.textos?.contacto ?? 'contacto').toLowerCase()}: lo pendiente y lo que haya que hacer, para que lo confirmes.`,
        rapidas: [],
        sugerencias: fin([
          '¿Qué tengo pendiente con esta persona?',
          edita(o.accesos, 'tareas') && 'Anotame una tarea para llamarla mañana',
          vende && edita(o.accesos, 'embudo') && 'Poné el próximo paso',
          r.turnos && edita(o.accesos, 'turnos') ? darTurno : vende && edita(o.accesos, 'agenda') && `Agendale ${cita}`,
        ]),
      };
    case 'productos':
      return {
        texto: 'Para la descripción de un producto, abrilo y tocá "Escribir con Pipo": la armo con el nombre, el precio y la foto.',
        rapidas: [],
        sugerencias: fin(['¿Qué productos tenemos?', 'Escribime un mensaje corto para ofrecer un producto por WhatsApp']),
      };
    case 'propiedades':
      if (!r.inmobiliaria) return null;
      return {
        texto: 'Busco en la cartera y te digo a quién ofrecerle cada propiedad. La descripción del aviso se escribe con "Escribir con Pipo" en la ficha.',
        rapidas: [],
        sugerencias: fin(sugerenciasDelRubro({ ...o.empresa, plantillas: ['inmobiliaria'] }, o.accesos)),
      };
    case 'turnos':
      if (!r.turnos || !ve(o.accesos, 'turnos')) return null;
      return {
        texto: r.tipo === 'clases' ? 'Te ayudo con las clases: cómo vienen, dónde queda lugar y a quién recuperar.' : r.tipo === 'gastronomia' ? 'Te ayudo con las reservas: las de hoy, dónde hay mesa y a quién recuperar.' : 'Te ayudo con la agenda: los turnos de hoy, los huecos libres y a quién recuperar.',
        rapidas: [],
        sugerencias: fin(sugerenciasDelRubro({ ...o.empresa, plantillas: ['turnos'] }, o.accesos)),
      };
    case 'pedidos':
      if (!o.empresa.pedidos || !ve(o.accesos, 'proyectos')) return null;
      return {
        texto: 'Te ayudo con los pedidos: qué hay para confirmar, qué está atrasado y cuánto se vendió. También los cargo o los muevo si me decís (vos confirmás).',
        rapidas: [],
        sugerencias: fin(['¿Cómo vienen los pedidos hoy?', '¿Qué es lo más pedido de la semana?', ...(edita(o.accesos, 'proyectos') ? ['Anotá un pedido de 2 docenas de empanadas para Juan, retira a las 21'] : [])]),
      };
    case 'reportes':
      if (!o.gestion) return null;
      return {
        texto: 'Te explico los números en simple: qué está bien, qué preocupa y qué conviene hacer.',
        rapidas: [],
        sugerencias: fin(['Explicame los números del reporte en simple', '¿Qué está bien y qué me tiene que preocupar?', '¿Qué hago para mejorar este mes?']),
      };
    default:
      return null;
  }
}
