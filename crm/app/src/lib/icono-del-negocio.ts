/** CV-14: cambia el favicon y el ícono del celular por el logo del negocio (en sus páginas públicas). */
export function usarIconoDelNegocio(logo: string | null | undefined) {
  if (!logo) return;
  for (const rel of ['icon', 'apple-touch-icon']) {
    document.querySelectorAll(`link[rel="${rel}"]`).forEach((l) => l.remove());
    const link = document.createElement('link');
    link.rel = rel;
    link.href = logo;
    document.head.appendChild(link);
  }
}
