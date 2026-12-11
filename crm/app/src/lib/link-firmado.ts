/**
 * ¿Sirve todavía el link firmado que ya tenía este archivo? (05/10) Cada vuelta
 * (cada 4 s) el servidor firma links nuevos para el mismo archivo; si se
 * cambiaba, el audio que estaba sonando se recargaba y volvía a cero (y las
 * fotos parpadeaban). Se conserva el de antes mientras sea del mismo archivo
 * y le queden más de 5 minutos.
 */
export function linkQueSirve(antes: string | null | undefined, ahora: string | null | undefined): string | null | undefined {
  if (!antes || !ahora || antes === ahora) return ahora;
  const sinFirma = (u: string) => u.split('?')[0];
  if (sinFirma(antes) !== sinFirma(ahora)) return ahora;
  try {
    const token = new URL(antes).searchParams.get('token');
    const datos = token ? JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) : null;
    if (typeof datos?.exp === 'number' && datos.exp * 1000 - Date.now() > 5 * 60_000) return antes;
  } catch {
    /* no se pudo leer cuándo vence: el nuevo */
  }
  return ahora;
}
