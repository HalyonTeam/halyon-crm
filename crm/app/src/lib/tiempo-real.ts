/**
 * CV-30: avisos al instante. La API avisa por un canal abierto cuando algo
 * cambia en la empresa ("charlas", "turnos", "avisos", "tareas", "ventas" o
 * "todo"); cada parte de la app que escucha ese tema vuelve a pedir lo suyo.
 *
 * Si la llave está apagada en la API (o el canal se corta), todo sigue como
 * siempre: cada parte pregunta cada tanto. Con el canal andando, esas
 * consultas quedan de respaldo, una de cada cuatro.
 */
import { useEffect, useRef } from 'react';
import { abrirCanalDeEventos } from '@/lib/crm-api';

type Tema = 'charlas' | 'turnos' | 'avisos' | 'tareas' | 'ventas' | 'pedidos' | 'todo';
type Escucha = { temas: Tema[]; cb: () => void };

const escuchas = new Set<Escucha>();
let conectado = false;
let control: AbortController | null = null;
let reintento: ReturnType<typeof setTimeout> | null = null;
let espera = 5_000;
let activo = false;

/** ¿Está andando el canal? */
export const tiempoRealConectado = () => conectado;

/** Llama a `cb` cuando cambia algo de esos temas (o "todo"). Devuelve cómo dejar de escuchar. */
export function alCambiar(temas: Tema[], cb: () => void): () => void {
  const e = { temas, cb };
  escuchas.add(e);
  return () => escuchas.delete(e);
}

/** Lo mismo, como hook: con la pantalla abierta, se actualiza al instante. */
export function useAlCambiar(temas: Tema[], cb: () => void) {
  const ref = useRef(cb);
  ref.current = cb;
  const clave = temas.join(',');
  useEffect(() => alCambiar(clave.split(',') as Tema[], () => ref.current()), [clave]);
}

/**
 * Para las consultas de respaldo: devuelve una función que dice si esta vez
 * hay que preguntar (siempre sin canal; una de cada `cada` con el canal andando).
 */
export function respaldo(cada = 4): () => boolean {
  let n = 0;
  return () => !conectado || ++n % cada === 0;
}

/** Reparte un aviso (exportado para las pruebas). */
export function repartir(que: string) {
  for (const e of escuchas) if (que === 'todo' || e.temas.includes(que as Tema) || e.temas.includes('todo')) e.cb();
}

/** Lee el canal: bloques separados por una línea en blanco ("event: …" y "data: …"). */
export function leerBloque(bloque: string): { evento: string; datos: unknown } | null {
  let evento = 'message';
  let datos = '';
  for (const linea of bloque.split('\n')) {
    if (linea.startsWith('event:')) evento = linea.slice(6).trim();
    else if (linea.startsWith('data:')) datos += linea.slice(5).trim();
  }
  if (!datos) return null;
  try {
    return { evento, datos: JSON.parse(datos) };
  } catch {
    return null;
  }
}

async function conectar() {
  if (!activo) return;
  control = new AbortController();
  try {
    const r = await abrirCanalDeEventos(control.signal);
    const tipo = r.headers.get('content-type') ?? '';
    // Llave apagada en la API: no se insiste por un buen rato
    if (r.ok && tipo.includes('application/json')) {
      conectado = false;
      return programar(10 * 60_000);
    }
    if (!r.ok || !r.body) throw new Error(`canal ${r.status}`);
    const lector = r.body.getReader();
    const deco = new TextDecoder();
    let resto = '';
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      resto += deco.decode(value, { stream: true });
      let i;
      while ((i = resto.indexOf('\n\n')) >= 0) {
        const b = leerBloque(resto.slice(0, i));
        resto = resto.slice(i + 2);
        if (!b) continue;
        if (b.evento === 'hola') {
          conectado = true;
          espera = 5_000;
          // Al conectar (o reconectar) se pone todo al día: se pudo perder algo
          repartir('todo');
        } else if (b.evento === 'cambio') repartir(String((b.datos as { que?: string })?.que ?? 'todo'));
      }
    }
    throw new Error('canal cerrado');
  } catch {
    conectado = false;
    if (!activo) return;
    programar(espera);
    espera = Math.min(espera * 2, 60_000);
  }
}

function programar(ms: number) {
  if (reintento) clearTimeout(reintento);
  reintento = setTimeout(conectar, ms);
}

/** Con la sesión adentro del CRM: abre el canal (y lo reabre si se corta). */
export function iniciarTiempoReal() {
  if (activo) return;
  activo = true;
  conectar();
}

/** Al salir (cerrar sesión, cambiar de empresa): cierra el canal. */
export function detenerTiempoReal() {
  activo = false;
  conectado = false;
  if (reintento) clearTimeout(reintento);
  reintento = null;
  control?.abort();
  control = null;
}
