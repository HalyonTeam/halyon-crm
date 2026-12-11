/**
 * T1 (auditoría de diseño, CV-32): "¿Seguro?" con el cuadro propio de la app,
 * no con `confirm()` del navegador (en el navegador de Maxi `confirm()` no
 * existe: la acción no se hacía y nadie se enteraba). Se usa igual:
 *
 *   if (!(await preguntar('¿Borrar esta foto?'))) return;
 *
 * El cuadro lo dibuja <Preguntador /> (montado una vez, en App).
 */
export interface Pregunta {
  titulo: string;
  texto: string;
  si: string;
  peligro: boolean;
}

type Pendiente = Pregunta & { responder: (si: boolean) => void };
let actual: Pendiente | null = null;
const subs = new Set<(p: Pendiente | null) => void>();
const avisar = () => subs.forEach((s) => s(actual));

/** Lo que borra, saca o corta va en rojo. */
const PELIGRO = /\b(borrar|eliminar|sacar|sacarle|desconectar|cortar|cancelar|dar de baja|archivar|apagar|limpiar)\b/i;

/** Parte el texto: la primera pregunta es el título y el resto, la explicación. */
export function armarPregunta(mensaje: string, opciones: Partial<Pregunta> = {}): Pregunta {
  const limpio = mensaje.trim();
  const fin = limpio.indexOf('?');
  const conTitulo = fin > 0 && fin < 140;
  const titulo = opciones.titulo ?? (conTitulo ? limpio.slice(0, fin + 1).trim() : '¿Seguro?');
  const texto = opciones.texto ?? (conTitulo ? limpio.slice(fin + 1).trim() : limpio);
  const peligro = opciones.peligro ?? PELIGRO.test(titulo);
  return { titulo, texto, si: opciones.si ?? (peligro ? 'Sí, seguir' : 'Sí'), peligro };
}

export function preguntar(mensaje: string, opciones: Partial<Pregunta> = {}): Promise<boolean> {
  // Si hay otra abierta, esa se da por cancelada
  actual?.responder(false);
  return new Promise<boolean>((resolver) => {
    const p: Pendiente = {
      ...armarPregunta(mensaje, opciones),
      responder: (si) => {
        if (actual === p) {
          actual = null;
          avisar();
        }
        resolver(si);
      },
    };
    actual = p;
    avisar();
  });
}

export function suscribirPreguntas(fn: (p: Pendiente | null) => void) {
  subs.add(fn);
  fn(actual);
  return () => {
    subs.delete(fn);
  };
}
