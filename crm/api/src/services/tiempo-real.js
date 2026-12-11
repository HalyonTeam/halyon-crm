// CV-30: avisos al instante. La API le avisa a la app abierta de cada empresa
// apenas cambia algo (entra un mensaje, se saca o cambia un turno, llega un
// aviso), en vez de que la app pregunte cada tantos segundos. Sin el Realtime
// de Supabase: la API ya pasa por todos esos cambios y los reenvía por un
// canal abierto (Server-Sent Events) a quienes tienen la app abierta.
//
// Llave: TIEMPO_REAL=si. Apagado, la app sigue preguntando cada tanto como
// siempre (y la ruta lo dice, así no insiste). Prendido, la consulta queda
// solo de respaldo, más espaciada.
//
// El aviso dice solo QUÉ cambió ("charlas", "turnos", "avisos", "todo"): la
// app vuelve a pedir lo suyo a la API, que aplica los permisos de cada rol.
// Así nadie recibe datos que no puede ver.
//
// Una sola API (Dokploy) → los canales viven en memoria. Si un día hay varias,
// esto pasa a un canal compartido (Redis o Postgres NOTIFY).

const canales = new Map(); // workspaceId → Set<res>
const pendientes = new Map(); // `${ws}:${que}` → timeout (agrupa ráfagas)
const MAX_POR_EMPRESA = 60;
// B5: nadie copa el cupo de su empresa con muchas pestañas…
const MAX_POR_PERSONA = 6;
const LATIDO_MS = 25_000;
// …y cada canal se renueva cada tanto: la app se reconecta sola con la sesión
// al día, así quien ya no es parte de la empresa no sigue enterándose.
const VIDA_MS = Number(process.env.TIEMPO_REAL_VIDA_MS) || 30 * 60_000;
const AGRUPAR_MS = 250;

export const tiempoRealPrendido = (env = process.env) => env.TIEMPO_REAL === 'si';

/** Cuántas conexiones abiertas hay (para la salud y las pruebas). */
export const conexionesAbiertas = () => [...canales.values()].reduce((n, s) => n + s.size, 0);

/**
 * Escribe en un canal solo si sigue abierto (05/10): escribir en uno ya
 * cerrado no tira acá, emite 'error' en la respuesta y, sin nadie escuchando,
 * tira abajo la API entera.
 */
function escribir(res, texto) {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(texto);
  } catch {
    /* la conexión se cayó: se limpia al cerrarse */
  }
}

/** Avisa a la app abierta de esa empresa que cambió algo de esa sección. */
export function avisarCambio(workspaceId, que = 'todo') {
  if (!tiempoRealPrendido() || !workspaceId || !canales.has(workspaceId)) return;
  const clave = `${workspaceId}:${que}`;
  if (pendientes.has(clave)) return;
  pendientes.set(
    clave,
    setTimeout(() => {
      pendientes.delete(clave);
      const linea = `event: cambio\ndata: ${JSON.stringify({ que })}\n\n`;
      for (const res of canales.get(workspaceId) ?? []) escribir(res, linea);
    }, AGRUPAR_MS),
  );
}

/** Cierra los canales abiertos de una persona (la sacaron, le cambiaron el rol). */
export function cerrarCanalesDe(uid) {
  if (!uid) return;
  for (const set of canales.values())
    for (const res of set)
      if (res.quienEs === uid) {
        set.delete(res);
        try {
          res.end();
        } catch {
          /* ya estaba cerrado */
        }
      }
}

/** Qué sección toca una ruta de la API (para el aviso). */
export function seccionDeRuta(ruta = '') {
  if (/^\/api\/(conversaciones|comentarios|email|correo|kapso|canales)/.test(ruta)) return 'charlas';
  if (/^\/api\/(turnos|clases|fijas|salon|reservations|calendario|reuniones|fidelidad)/.test(ruta)) return 'turnos';
  if (/^\/api\/(notificaciones|avisos)/.test(ruta)) return 'avisos';
  if (/^\/api\/(tasks|tareas)/.test(ruta)) return 'tareas';
  if (/^\/api\/pedidos/.test(ruta)) return 'pedidos';
  if (/^\/api\/(leads|embudo|projects|proyectos|contacts)/.test(ruta)) return 'ventas';
  return 'todo';
}

/** GET /api/eventos: el canal abierto de la app (Server-Sent Events). */
export const handleEventos = async (req, res, _params, _url, user) => {
  const ws = user?.workspaceId;
  if (!tiempoRealPrendido() || !ws) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, prendido: false }));
    return;
  }
  const set = canales.get(ws) ?? new Set();
  const quien = user.uid ?? user.memberId ?? null;
  const deEsaPersona = [...set].filter((r) => r.quienEs === quien).length;
  if (set.size >= MAX_POR_EMPRESA || deEsaPersona >= MAX_POR_PERSONA) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Demasiadas pestañas abiertas' }));
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // Que ningún proxy junte los avisos antes de mandarlos
    'X-Accel-Buffering': 'no',
  });
  // Un error de la conexión (por ejemplo, escribir justo después de cerrarla) no tira la API
  res.on('error', () => {});
  escribir(res, `retry: 5000\nevent: hola\ndata: ${JSON.stringify({ prendido: true })}\n\n`);
  res.quienEs = quien;
  set.add(res);
  canales.set(ws, set);
  const latido = setInterval(() => escribir(res, ': sigo\n\n'), LATIDO_MS);
  const vence = setTimeout(() => {
    cerrar();
    res.end();
  }, VIDA_MS);
  function cerrar() {
    clearInterval(latido);
    clearTimeout(vence);
    set.delete(res);
    if (!set.size) canales.delete(ws);
  }
  req.on('close', cerrar);
  res.on('close', cerrar);
};

export const rutas = [['GET', '/api/eventos', handleEventos]];
