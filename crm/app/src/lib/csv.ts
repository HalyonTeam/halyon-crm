/**
 * CSV simple y robusto para importar/exportar contactos.
 * Detecta el separador (coma, punto y coma o tab), respeta comillas y el BOM
 * que agrega Excel. Exporta con ";" y BOM para que Excel en castellano lo abra bien.
 */

export function detectarSeparador(texto: string): string {
  const primera = texto.split(/\r?\n/)[0] ?? '';
  const cuentas = [',', ';', '\t'].map((s) => [s, primera.split(s).length - 1] as const);
  cuentas.sort((a, b) => b[1] - a[1]);
  return cuentas[0]![1] > 0 ? cuentas[0]![0] : ',';
}

export function leerCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, '');
  const sep = detectarSeparador(t);
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (comillas) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          campo += '"';
          i++;
        } else comillas = false;
      } else campo += c;
      continue;
    }
    if (c === '"') comillas = true;
    else if (c === sep) {
      fila.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo);
      campo = '';
      if (fila.some((x) => x.trim() !== '')) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  fila.push(campo);
  if (fila.some((x) => x.trim() !== '')) filas.push(fila);
  return filas.map((f) => f.map((x) => x.trim()));
}

export function escribirCsv(filas: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + filas.map((f) => f.map(esc).join(';')).join('\r\n');
}

export function descargar(nombre: string, contenido: string, tipo = 'text/csv;charset=utf-8') {
  const blob = new Blob([contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Campos del contacto y cómo suelen llamarse las columnas. */
export const COLUMNAS_CONTACTO = {
  name: ['nombre', 'persona', 'name', 'contacto', 'nombre y apellido', 'full name'],
  company: ['negocio', 'empresa', 'comercio', 'company', 'razon social', 'razón social', 'local'],
  phone: ['whatsapp', 'telefono', 'teléfono', 'celular', 'phone', 'tel', 'movil', 'móvil', 'numero', 'número'],
  email: ['mail', 'email', 'e-mail', 'correo', 'correo electronico', 'correo electrónico'],
  instagram: ['instagram', 'ig', 'usuario instagram'],
  website: ['web', 'sitio', 'sitio web', 'website', 'pagina', 'página', 'url'],
  rubro: ['rubro', 'categoria', 'categoría', 'industria', 'actividad'],
  ciudad: ['ciudad', 'localidad', 'zona', 'city', 'provincia'],
  notes: ['notas', 'nota', 'observaciones', 'comentarios', 'notes'],
} as const;

export type CampoContacto = keyof typeof COLUMNAS_CONTACTO;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Adivina qué campo es cada columna según su encabezado. */
export function adivinarColumnas(encabezados: string[]): (CampoContacto | null)[] {
  const usados = new Set<CampoContacto>();
  return encabezados.map((h) => {
    const n = norm(h);
    for (const [campo, nombres] of Object.entries(COLUMNAS_CONTACTO) as [CampoContacto, readonly string[]][]) {
      if (usados.has(campo)) continue;
      if (nombres.some((x) => norm(x) === n) || nombres.some((x) => n.startsWith(norm(x)))) {
        usados.add(campo);
        return campo;
      }
    }
    return null;
  });
}
