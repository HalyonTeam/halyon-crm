// Lo que Pipo sabe de cómo se usa el CRM (P5, Bloque 16; CV-59, 03/10).
//
// CV-59: Pipo busca en la documentación (crm/ayuda, publicada en
// ayuda.tudominio.com) con la herramienta buscar_en_la_ayuda y contesta con esos
// pasos y el link a la guía. El índice está en src/data/ayuda.json (lo arma
// scripts/indice-ayuda.mjs). Si la guía no lo explica, no inventa: ofrece
// llevar a Configuración o derivar a quien administra o a Halyon (por mail).
//
// Punto de entrada para B7: cargar las secciones de la guía en GUIA (o leerlas
// de la página de documentación) con esta forma:
//   { id, titulo, rubros: ['ventas' | 'inmobiliaria' | 'turnos'] | null,
//     solo_gestion: boolean, texto, link }
// guiaParaPipo() las filtra por rubro y rol y las pasa a las instrucciones.
// Si crece mucho, pasar a una herramienta "buscar_en_la_guia" en vez de
// meter todo en el prompt.
import { readFileSync } from 'node:fs';
import { MARCA } from '../config.js';
import { MAIL_SOPORTE } from './planes.js';
import { rubrosDe } from './pipo-rubro.js';

// El soporte de Halyon es por mail (decisión de Maxi, 29/09): su WhatsApp es para ventas.

/** Las secciones de la guía del CRM (para meter en las instrucciones; vacía: Pipo busca con la herramienta). */
export const GUIA = [];

/** CV-59: el índice de la documentación (título, link, rubros y texto de cada guía). */
let _indice = null;
function indiceDeLaAyuda() {
  if (!_indice) {
    try {
      // Las guías dicen {{soporte}} donde va el mail de soporte de esta instalación
      const texto = readFileSync(new URL('../data/ayuda.json', import.meta.url), 'utf8').replaceAll('{{soporte}}', MARCA.soporte);
      // El índice trae la ruta de cada guía; el link se arma con el sitio de ayuda de esta instalación (si tiene)
      _indice = JSON.parse(texto).map((g) => ({ ...g, link: MARCA.ayuda && g.link != null ? `${MARCA.ayuda}${g.link}` : null }));
    } catch {
      _indice = [];
    }
  }
  return _indice;
}

const sinAcentos = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const VACIAS = new Set(['como', 'que', 'para', 'con', 'una', 'uno', 'los', 'las', 'del', 'por', 'hago', 'puedo', 'tengo', 'quiero', 'esta', 'este', 'donde', 'cuando', 'sobre', 'hay', 'mis', 'mi', 'se', 'el', 'la', 'de', 'en', 'un', 'y', 'o', 'a', 'me', 'lo', 'le', 'al', 'es']);
const palabras = (t) => sinAcentos(t).split(/[^a-z0-9ñ]+/).filter((x) => x.length > 2 && !VACIAS.has(x));

/** ¿La guía es para esta empresa y esta persona? */
function guiaParaEsta(g, perfil, gestion) {
  if (g.solo_gestion && !gestion) return false;
  const r = rubrosDe(perfil);
  const rubros = g.rubros ?? ['todos'];
  if (rubros.includes('todos')) return true;
  const turnos = r.turnos && ((r.tipo === 'clases' && rubros.includes('clases')) || (r.tipo === 'gastronomia' && rubros.includes('mesas')) || (r.tipo === 'servicios' && rubros.includes('turnos')));
  return turnos || (r.ventas && rubros.includes('ventas')) || (r.inmobiliaria && rubros.includes('inmobiliaria'));
}

/**
 * CV-59 · las guías que mejor contestan la pregunta (hasta 3), solo las del
 * rubro de la empresa y las que esta persona puede usar. Cuenta las palabras
 * que coinciden: en el título y las palabras clave valen más.
 */
export function buscarEnLaAyuda(pregunta, perfil, gestion = false) {
  const buscadas = [...new Set(palabras(pregunta))];
  if (!buscadas.length) return [];
  const puntos = (g) => {
    const titulo = new Set(palabras(g.titulo));
    const clave = new Set(palabras(g.palabras.join(' ')));
    const desc = new Set(palabras(g.descripcion));
    const texto = sinAcentos(g.texto);
    const n = buscadas.reduce((n, p) => n + (titulo.has(p) ? 4 : 0) + (clave.has(p) ? 3 : 0) + (desc.has(p) ? 2 : 0) + (texto.includes(p) ? 1 : 0), 0);
    // El título entero en la pregunta ("conectar whatsapp" en "cómo conecto whatsapp") la pone primera
    const raiz = (x) => x.slice(0, 5);
    const todas = [...titulo].length > 0 && [...titulo].every((w) => buscadas.some((b) => raiz(b) === raiz(w)));
    return n + (todas ? 6 : 0);
  };
  return indiceDeLaAyuda()
    .filter((g) => guiaParaEsta(g, perfil, gestion))
    .map((g) => ({ g, n: puntos(g) }))
    .filter((x) => x.n >= 3)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map(({ g }) => ({ titulo: g.titulo, link: g.link, texto: g.texto.slice(0, 1800) }));
}

/** Solo pruebas: una guía de mentira para ver que llega a las instrucciones. */
let _guiaDePrueba = null;
export function _usarGuiaDePrueba(g) {
  _guiaDePrueba = g;
}


/** Qué hay en cada sección de Configuración (lo verificado en la app; repasado el 14/10 contra crm/app/.../ajustes/page.tsx). */
function mapaDeConfiguracion(perfil, gestion) {
  const r = rubrosDe(perfil);
  const secciones = [['Mi cuenta', 'tu nombre, tu contraseña, la verificación en dos pasos, tus avisos, tu plan y tus empresas']];
  if (gestion) {
    secciones.push(
      ['Empresa', 'datos, logo y horarios'],
      ['Tu menú', 'qué secciones se ven en el menú y cuáles van abajo en el celular'],
      ['Equipo y permisos', 'quiénes usan el CRM, invitar gente y qué ve cada rol'],
      ['Canales', 'conectar WhatsApp, Instagram y Facebook, y las plantillas de WhatsApp'],
      ['Automatizaciones', 'prender o apagar la IA, el agente en cada número, pasar a una persona y guardar lo confiable'],
    );
  }
  secciones.push(['Laboratorio de Pipo', gestion ? 'practicar charlas, probar el agente, cómo responde el agente, saludo y cierre, correcciones y el laboratorio del agente' : 'practicar charlas con clientes inventados']);
  if (gestion) {
    secciones.push(['Conexiones', 'Google Calendar, el link del calendario para el celular y la casilla de mail (con la opción de contar los mails en Hoy, apagada de entrada)']);
    if (r.turnos) {
      secciones.push([r.tipo === 'clases' ? 'Clases' : r.tipo === 'gastronomia' ? 'Reservas' : 'Turnos', 'tipo de negocio, horarios, feriados, lo que se ofrece y las reglas (también desde el ⚙️ de la sección)']);
      secciones.push(['Tu página', 'el link para reservar: foto, textos y qué se muestra']);
    }
    if (r.inmobiliaria) secciones.push(['Tu página', 'el catálogo público de propiedades: foto, textos y contactos']);
    if (r.turnos || perfil?.pedidos) secciones.push(['Fidelización', 'tarjeta de sellos o puntos y gift cards']);
  }
  secciones.push(['Ayuda', `pedir ayuda al equipo de ${MARCA.nombre} y ver en qué está`]);
  return secciones.map(([n, q]) => `- Configuración → ${n}: ${q}.`).join('\n');
}

/** Las secciones de la guía que le sirven a esta empresa y esta persona. */
function seccionesDeLaGuia(perfil, gestion) {
  const r = rubrosDe(perfil);
  const lista = _guiaDePrueba ?? GUIA;
  return lista.filter((s) => (!s.rubros || s.rubros.some((x) => r[x])) && (!s.solo_gestion || gestion));
}

/**
 * Lo que va en las instrucciones de Pipo sobre cómo se usa el CRM: la guía
 * (cuando exista), el mapa de Configuración y la regla de no inventar.
 */
export function guiaParaPipo(perfil, user) {
  const gestion = ['owner', 'admin'].includes(user?.role);
  const guia = seccionesDeLaGuia(perfil, gestion);
  const aQuien = gestion ? `a ${MARCA.nombreCorto} por mail, a ${MAIL_SOPORTE} (también desde "Pedir ayuda" en el menú)` : `a quien administra el CRM en su empresa (o, si hace falta, a ${MARCA.nombreCorto} por mail, a ${MAIL_SOPORTE})`;
  const partes = [
    'Cómo se usa el CRM:',
    guia.length
      ? `Guía del CRM (usá solo esto para explicar pantallas y pasos${MARCA.ayuda ? ', con su link' : ''}):\n${guia.map((s) => `### ${s.titulo}${s.link ? ` (${s.link})` : ''}\n${s.texto}`).join('\n')}`
      : `Para preguntas de cómo se usa o se configura algo (pasos, botones, menús, por qué algo no anda), buscá primero con buscar_en_la_ayuda y explicá con lo que dice la guía: los pasos en corto, con los nombres de los botones tal cual${MARCA.ayuda ? `, y el link a la guía al final. Toda la documentación está en ${MARCA.ayuda}` : ''}. Además sabés esto de Configuración:`,
    mapaDeConfiguracion(perfil, gestion),
    `Si la guía no lo explica (o no encontraste nada), no lo inventes ni supongas: decí que no está en la guía, ofrecé ${gestion ? 'llevarlo a la sección de Configuración que corresponda (si está en la lista)' : 'decirle en qué sección de Configuración está (si está en la lista)'} y, si no alcanza, que pida ayuda: ${aQuien}.`,
  ];
  return partes.join('\n');
}
