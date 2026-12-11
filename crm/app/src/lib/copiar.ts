import { toast } from 'sonner';

/**
 * Copia un texto (un link) y avisa. Si el navegador no deja (http, permisos),
 * lo dice: el link igual está escrito en pantalla para seleccionarlo (T7).
 */
export async function copiarTexto(texto: string, aviso = 'Link copiado'): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(aviso);
    return true;
  } catch {
    toast.error('No se pudo copiar solo: tocá el link, se selecciona entero, y copialo.');
    return false;
  }
}
