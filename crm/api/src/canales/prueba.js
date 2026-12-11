// Cuentas de PRUEBA (empresas-demo.mjs): cuentas "de ejemplo" (proveedor
// `simulado`) marcadas con `datos.prueba = true`. Sirven para probar el CRM en
// vivo, también en producción, sin prender ningún modo simulado global:
//  - lo que se "manda" desde ellas (una persona, el agente, un recordatorio) no
//    sale a ningún lado, pero queda en la charla como enviado;
//  - el Super Admin (o el modo soporte) puede escribir como si fuera el
//    cliente (services/charla-prueba.js), y eso entra por el mismo camino que
//    un mensaje real.
// Las demás cuentas simuladas (las "de ejemplo" de dejar-ejemplos.mjs) siguen
// igual: se ven en la bandeja pero no mandan nada y lo dicen.
import { randomUUID } from 'node:crypto';

/** ¿Es una cuenta de prueba? (simulada y marcada; nunca una cuenta real) */
export const esCuentaDePrueba = (cuenta) => cuenta?.proveedor === 'simulado' && cuenta?.datos?.prueba === true;

const salida = (tipo, extra = {}) => ({
  externalId: `prueba-${tipo}-${randomUUID()}`,
  raw: { prueba: true, simulado: true, ...extra },
});

// El "proveedor": no llama a nadie. Devuelve un id propio para que el mensaje quede guardado.
export async function enviarTexto() {
  return salida('texto');
}

export async function enviarArchivo(_d, { tipo, voz = false } = {}) {
  return salida('archivo', { tipo: tipo ?? null, voz });
}

export async function enviarPlantilla(_d, { nombre, idioma, parametros = [] } = {}) {
  return salida('plantilla', { template: { name: nombre, language: idioma, parametros } });
}

/** CV-184: en una cuenta de prueba la reacción queda solo en la charla. */
export async function reaccionar() {
  return {};
}

export async function listarPlantillas() {
  return [];
}
