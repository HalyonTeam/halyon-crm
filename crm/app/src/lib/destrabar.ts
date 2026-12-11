/**
 * La página "trabada" (P31). Los menús, diálogos y paneles de Radix bloquean
 * la página mientras están abiertos: le ponen al body `pointer-events: none`
 * y `data-scroll-locked` (sin scroll). Si por algún camino se cierran sin
 * limpiar (un menú que abre un panel, una navegación en el medio), la página
 * queda sin scroll ni clics hasta recargar. Esto lo limpia cuando ya no hay
 * nada abierto.
 */
export const SELECTOR_CAPAS = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="menu"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
  '[data-radix-popper-content-wrapper]',
].join(', ');

export interface CuerpoLike {
  style: { pointerEvents: string; overflow: string };
  hasAttribute(nombre: string): boolean;
  removeAttribute(nombre: string): void;
}

/** Saca los bloqueos si no queda nada abierto. Devuelve true si destrabó algo. */
export function destrabar(body: CuerpoLike, hayCapaAbierta: boolean): boolean {
  if (hayCapaAbierta) return false;
  const trabado = body.style.pointerEvents === 'none' || body.hasAttribute('data-scroll-locked');
  if (!trabado) return false;
  body.style.pointerEvents = '';
  body.removeAttribute('data-scroll-locked');
  if (body.style.overflow === 'hidden') body.style.overflow = '';
  return true;
}

/** Vigila el body y lo destraba (un rato después de que se cierre todo). */
export function vigilarTrabas(doc: Document = document): () => void {
  let espera: number | undefined;
  const revisar = () => {
    window.clearTimeout(espera);
    espera = window.setTimeout(() => {
      if (destrabar(doc.body, !!doc.querySelector(SELECTOR_CAPAS))) console.warn('[halyon] la página quedó bloqueada y se destrabó');
    }, 400);
  };
  const obs = new MutationObserver(revisar);
  obs.observe(doc.body, { attributes: true, attributeFilter: ['style', 'data-scroll-locked'], childList: true });
  return () => {
    obs.disconnect();
    window.clearTimeout(espera);
  };
}
