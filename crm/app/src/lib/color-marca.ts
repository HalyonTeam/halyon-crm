/** Color de la marca con texto legible encima. */
export function colores(hex: string | null) {
  const ok = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : null;
  if (!ok) return { fondo: 'var(--ink)', texto: 'var(--paper)' };
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(ok.slice(i, i + 2), 16) / 255,
  );
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return { fondo: ok, texto: lum > 0.45 ? '#1A1712' : '#FFFFFF' };
}
