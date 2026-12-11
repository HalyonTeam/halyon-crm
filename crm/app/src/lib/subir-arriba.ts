/**
 * Tanda 2 (10/10): en la compu scrollea el panel blanco (#contenido), no la
 * ventana; en el celular, la ventana. Esto sube los dos.
 */
export function subirArriba() {
  window.scrollTo({ top: 0 });
  document.getElementById('contenido')?.scrollTo({ top: 0 });
}
