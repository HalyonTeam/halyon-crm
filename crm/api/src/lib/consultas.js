// Supabase (PostgREST) devuelve como mucho 1.000 filas por pedido aunque se
// pida más con .limit(): sin paginar, las listas largas se cortaban sin aviso
// (revisión de la base del 05/10). Esto lee de a 1.000 hasta el tope.

/**
 * Todas las filas de una consulta, de a 1.000. `consulta` arma la consulta de
 * nuevo en cada vuelta (sin .range ni .limit). `tope`: cuántas como mucho.
 */
export async function todas(consulta, { tope = 50_000 } = {}) {
  const out = [];
  for (let desde = 0; desde < tope; desde += 1000) {
    const hasta = Math.min(desde + 999, tope - 1);
    const { data, error } = await consulta().range(desde, hasta);
    if (error) return { data: out, error };
    out.push(...(data ?? []));
    if (!data || data.length < hasta - desde + 1) break;
  }
  return { data: out, error: null };
}

/**
 * Corre `fn` sobre cada elemento, de a `n` a la vez (el resultado, en el mismo
 * orden). Para no lanzar cientos de consultas juntas y llenar las conexiones
 * de la base (por ejemplo, Super Admin con muchas empresas).
 */
export async function enTandas(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const trabajar = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, trabajar));
  return out;
}
