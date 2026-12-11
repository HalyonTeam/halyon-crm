// Ayudas para probar rutas y servicios sin base ni red: una base simulada que
// anota cada consulta (tabla y pasos) y contesta lo que la prueba le diga, y un
// pedido y una respuesta HTTP de mentira. No reemplaza a base.mjs (Postgres en
// memoria): sirve cuando lo que se prueba es qué consulta hace el código y qué
// responde, no el SQL.
import { Readable } from 'node:stream';
import { mock } from 'node:test';

/**
 * Reemplaza `supabase.from` y `supabase.rpc`. `responder(tabla, pasos)` devuelve lo que
 * contesta esa consulta (`{ data, error }`); sin respuesta, contesta vacío y sin error.
 * Devuelve la lista de consultas hechas: `[{ tabla, pasos: [[método, ...args]] }]`.
 */
export function simularBase(supabase, responder = () => null) {
  const consultas = [];
  const consulta = (tabla) => {
    const pasos = [];
    const q = new Proxy(function () {}, {
      get(_objetivo, paso) {
        // Al esperarla (await) contesta según todo lo que se le pidió
        if (paso === 'then') return (bien, mal) => Promise.resolve(responder(tabla, pasos) ?? { data: null, error: null }).then(bien, mal);
        return (...args) => {
          pasos.push([paso, ...args]);
          return q;
        };
      },
    });
    consultas.push({ tabla, pasos });
    return q;
  };
  mock.method(supabase, 'from', (tabla) => consulta(tabla));
  mock.method(supabase, 'rpc', (nombre, args) => {
    const q = consulta(`rpc:${nombre}`);
    q.args(args);
    return q;
  });
  return consultas;
}

/** Las consultas a una tabla que hicieron cierto paso (por ejemplo, 'update'). */
export const consultasCon = (consultas, tabla, paso) => consultas.filter((c) => c.tabla === tabla && c.pasos.some(([p]) => p === paso));

/** El valor con el que se llamó a un paso de una consulta (`['eq', 'email', 'x']` → ['email', 'x']). */
export const argsDe = (consulta, paso) => consulta.pasos.filter(([p]) => p === paso).map(([, ...args]) => args);

/** Un pedido de mentira (con cuerpo JSON opcional) que sale de esa IP. */
export function pedidoFalso({ metodo = 'GET', ruta = '/', ip = '203.0.113.7', cuerpo = null, headers = {} } = {}) {
  const req = cuerpo == null ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(cuerpo))]);
  req.method = metodo;
  req.url = ruta;
  req.headers = { host: 'api.example.test', ...headers };
  req.socket = { remoteAddress: ip };
  return req;
}

/** Una respuesta de mentira: `terminada` se cumple con { status, headers, cuerpo } cuando el código responde. */
export function respuestaFalsa() {
  const headers = {};
  let listo;
  const terminada = new Promise((r) => (listo = r));
  const res = {
    statusCode: 200,
    headersSent: false,
    setHeader: (k, v) => void (headers[String(k).toLowerCase()] = v),
    getHeader: (k) => headers[String(k).toLowerCase()],
    writeHead(status, h = {}) {
      this.statusCode = status;
      for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v;
      this.headersSent = true;
      return this;
    },
    end(texto) {
      let cuerpo = texto ? String(texto) : '';
      try {
        cuerpo = JSON.parse(cuerpo);
      } catch {
        // No era JSON (una redirección o una imagen): queda el texto
      }
      listo({ status: this.statusCode, headers, cuerpo });
    },
    on: () => res,
    once: () => res,
  };
  return { res, terminada };
}
