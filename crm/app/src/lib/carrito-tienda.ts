/**
 * El carrito de la tienda queda guardado en el navegador. Si el negocio
 * cambió algo mientras tanto (borró un producto, una opción o un talle, o lo
 * dejó sin stock), ese renglón ya no se puede pedir: la API lo rechaza y hasta
 * el cálculo de promos falla. Al abrir la tienda se saca lo que ya no existe
 * y se actualizan los precios de las opciones (13/10).
 */
type Opcion = { grupo: string; opcion: string; precio: number };
type Renglon = { product_id: string; cantidad: number; opciones: Opcion[]; variante?: { id: string; nombre: string; precio: number | null } | null };
type ProductoTienda = {
  id: string;
  sin_stock: boolean;
  opciones: { nombre: string; opciones: { nombre: string; precio: number }[] }[];
  variantes?: { id: string; nombre: string; precio: number | null; sin_stock: boolean }[];
};

export function carritoVigente<R extends Renglon>(carrito: Record<string, R>, productos: ProductoTienda[]): Record<string, R> {
  const salida: Record<string, R> = {};
  for (const [clave, l] of Object.entries(carrito)) {
    const p = productos.find((x) => x.id === l.product_id);
    if (!p || p.sin_stock) continue;
    const variante = l.variante ? (p.variantes ?? []).find((v) => v.id === l.variante!.id && !v.sin_stock) : null;
    if (l.variante && !variante) continue;
    const opciones: Opcion[] = [];
    let valen = true;
    for (const o of l.opciones) {
      const actual = p.opciones.find((g) => g.nombre === o.grupo)?.opciones.find((x) => x.nombre === o.opcion);
      if (!actual) {
        valen = false;
        break;
      }
      opciones.push({ ...o, precio: actual.precio });
    }
    if (!valen) continue;
    salida[clave] = { ...l, opciones, ...(variante ? { variante: { id: variante.id, nombre: variante.nombre, precio: variante.precio } } : {}) };
  }
  return salida;
}
