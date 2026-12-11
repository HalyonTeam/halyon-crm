/**
 * Achica una foto antes de subirla (las del celular pesan 3 a 6 MB): lado
 * mayor hasta 1600 px, en JPG. Si el navegador no puede, sube la original.
 */
export async function achicarFoto(
  archivo: File,
  lado = 1600,
  calidad = 0.85,
): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(archivo);
    const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    if (escala === 1 && archivo.size < 1_500_000) return archivo;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * escala);
    canvas.height = Math.round(bmp.height * escala);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) =>
      canvas.toBlob(r, 'image/jpeg', calidad),
    );
    return blob ?? archivo;
  } catch {
    return archivo;
  }
}
