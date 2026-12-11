/**
 * CV-42: achica una foto en el navegador antes de subirla (cuadrada, 256 px,
 * JPG): queda en unos 20 a 40 KB.
 */
export async function achicarFoto(archivo: File, lado = 256): Promise<string> {
  if (!/^image\/(png|jpeg|webp|heic|heif)$/i.test(archivo.type)) throw new Error('Elegí una foto (JPG, PNG o WebP).');
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error('No pudimos abrir esa foto. Probá con otra.'));
      i.src = url;
    });
    const recorte = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = lado;
    canvas.height = lado;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No pudimos preparar la foto.');
    ctx.drawImage(img, (img.naturalWidth - recorte) / 2, (img.naturalHeight - recorte) / 2, recorte, recorte, 0, 0, lado, lado);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 10/10: la foto de un servicio, apaisada para las tarjetas de la página pública:
 * como mucho 1200 px de ancho, sin recortar, en JPG (unos 100 a 200 KB).
 */
export async function achicarFotoAncha(archivo: File, ancho = 1200): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp|heic|heif)$/i.test(archivo.type)) throw new Error('Elegí una foto (JPG, PNG o WebP).');
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error('No pudimos abrir esa foto. Probá con otra.'));
      i.src = url;
    });
    const escala = Math.min(1, ancho / img.naturalWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * escala);
    canvas.height = Math.round(img.naturalHeight * escala);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No pudimos preparar la foto.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((ok, mal) => canvas.toBlob((b) => (b ? ok(b) : mal(new Error('No pudimos preparar la foto.'))), 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}
