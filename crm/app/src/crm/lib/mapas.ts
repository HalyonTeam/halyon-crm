/**
 * Ubicación de las propiedades en Google Maps (P27). Sin clave de Google:
 * el mapa embebido y el link de búsqueda andan con la dirección sola.
 */

/** "San Martín 845, Centro, Tandil, Argentina" (o null si no hay dirección). */
export function lugarDePropiedad(
  d:
    | { direccion?: string | null; localidad?: string | null }
    | null
    | undefined,
  ciudadEmpresa?: string | null,
): string | null {
  const direccion = d?.direccion?.trim();
  if (!direccion) return null;
  const ciudad = (d?.localidad || ciudadEmpresa || '').trim();
  const partes = [direccion];
  // Si la dirección ya dice la ciudad, no se repite
  if (ciudad && !direccion.toLowerCase().includes(ciudad.toLowerCase()))
    partes.push(ciudad);
  if (!/argentina/i.test(partes.join(' '))) partes.push('Argentina');
  return partes.join(', ');
}

/** Link para abrir el lugar en Google Maps (celular: abre la app). */
export const linkMapa = (lugar: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lugar)}`;

/** Dirección del mapa embebido (iframe). */
export const mapaEmbebido = (lugar: string) =>
  `https://www.google.com/maps?q=${encodeURIComponent(lugar)}&output=embed`;

/** Texto para mandarle la ubicación a un cliente. */
export function textoUbicacion({
  nombre,
  direccion,
  lugar,
  saludo,
}: {
  nombre: string;
  direccion: string;
  lugar: string;
  saludo?: string | null;
}): string {
  const hola = saludo ? `Hola ${saludo.split(' ')[0]}, ` : '';
  return `${hola}te paso la ubicación de ${nombre}: ${direccion}\n${linkMapa(lugar)}`;
}
