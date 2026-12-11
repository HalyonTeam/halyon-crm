// CV-59 · arma el índice de la documentación (crm/ayuda) para que Pipo
// conteste con lo que dicen las guías. La API no tiene la carpeta crm/ayuda
// en producción (se publica sola), así que el índice va en src/data/ayuda.json.
//
//   node scripts/indice-ayuda.mjs
//
// Hay que correrlo cada vez que cambian las guías (la prueba
// test/pipo-ayuda-cv59.test.mjs avisa si quedó viejo).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const CARPETA_AYUDA = join(AQUI, '../../ayuda');
export const ARCHIVO_INDICE = join(AQUI, '../src/data/ayuda.json');
const FUERA = new Set(['README.md', 'PENDIENTES.md']);

function guias(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((n) => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return guias(p);
      return n.endsWith('.md') && !FUERA.has(n) ? [p] : [];
    });
}

/** Lo de arriba entre --- (title, description, rubros, palabras_clave…). */
function cabecera(texto) {
  const m = texto.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { datos: {}, cuerpo: texto };
  const datos = {};
  for (const linea of m[1].split('\n')) {
    const k = linea.match(/^([a-z_]+):\s*(.*)$/);
    if (!k) continue;
    const valor = k[2].replace(/\s+#.*$/, '').trim();
    datos[k[1]] = valor.startsWith('[')
      ? valor
          .slice(1, -1)
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
      : valor.replace(/^["']|["']$/g, '');
  }
  return { datos, cuerpo: texto.slice(m[0].length) };
}

/** La dirección publicada: sin los números del principio ni el .md (00.index es la carpeta). */
function linkDe(archivo) {
  const partes = relative(CARPETA_AYUDA, archivo)
    .replace(/\.md$/, '')
    .split('/')
    .map((x) => x.replace(/^\d+\./, ''));
  if (partes.at(-1) === 'index') partes.pop();
  // Solo la ruta: el dominio es el del sitio de ayuda de cada instalación (MARCA_AYUDA)
  return `/${partes.join('/')}`.replace(/\/$/, '');
}

/** El texto de la guía, sin marcas de Markdown que no le sirven a Pipo. */
function limpio(cuerpo) {
  return cuerpo
    .replace(/^::.*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 3500);
}

export function armarIndice() {
  return guias(CARPETA_AYUDA).map((archivo) => {
    const { datos, cuerpo } = cabecera(readFileSync(archivo, 'utf8'));
    return {
      titulo: datos.title ?? '',
      descripcion: datos.description ?? '',
      rubros: Array.isArray(datos.rubros) ? datos.rubros : ['todos'],
      palabras: Array.isArray(datos.palabras_clave) ? datos.palabras_clave : [],
      solo_gestion: datos.solo_gestion === 'true',
      pantalla: datos.pantalla || null,
      link: linkDe(archivo),
      texto: limpio(cuerpo),
    };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const indice = armarIndice();
  writeFileSync(ARCHIVO_INDICE, `${JSON.stringify(indice, null, 1)}\n`);
  console.log(`Índice de la ayuda: ${indice.length} guías en ${relative(process.cwd(), ARCHIVO_INDICE)}`);
}
