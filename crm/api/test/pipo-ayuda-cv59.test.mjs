// CV-59 · Pipo contesta con lo que dice la documentación (crm/ayuda), con el
// link a la guía, y no inventa lo que no está.
process.env.IA_MODE = 'simulado';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armarIndice } from '../scripts/indice-ayuda.mjs';
import { buscarEnLaAyuda } from '../src/services/pipo-guia.js';
import { perfilDe } from '../src/services/plantillas.js';
import { MARCA } from '../src/config.js';

const turnos = perfilDe({ plantillas: ['turnos'], config: {} });
const ventas = perfilDe({ plantillas: ['ventas'], config: {} });

describe('CV-59 · Pipo con la documentación', () => {
  it('el índice está al día con las guías (si no: node scripts/indice-ayuda.mjs)', () => {
    const guardado = JSON.parse(readFileSync(new URL('../src/data/ayuda.json', import.meta.url), 'utf8'));
    assert.deepEqual(guardado, armarIndice());
  });

  it('encuentra la guía de cada pregunta, con su link', () => {
    const wa = buscarEnLaAyuda('¿cómo conecto el WhatsApp?', ventas, true);
    assert.equal(wa[0].titulo, 'Conectar WhatsApp');
    // El link sale del sitio de ayuda de la instalación; sin MARCA_AYUDA no hay link
    assert.equal(wa[0].link, MARCA.ayuda ? `${MARCA.ayuda}/general/empezar/conectar-whatsapp` : null);
    assert.ok(buscarEnLaAyuda('no me llegan los avisos al celular', turnos)[0].titulo.includes('avisos'));
    assert.deepEqual(buscarEnLaAyuda('receta de empanadas', turnos), [], 'lo que no está, no lo inventa');
  });

  it('solo las guías del rubro de la empresa y las que la persona puede usar', () => {
    const v = buscarEnLaAyuda('cómo configuro los feriados', ventas, true);
    assert.ok(!v.some((g) => /feriado/i.test(g.titulo)), 'a ventas no le da guías de turnos');
    const configurar = (g) => g.titulo === 'Configurar turnos';
    assert.ok(buscarEnLaAyuda('configurar turnos servicios', turnos, true).some(configurar));
    assert.ok(!buscarEnLaAyuda('configurar turnos servicios', turnos, false).some(configurar), 'lo de dueños no le llega a quien no administra');
  });

  it('CV-56: la ayuda está al día con la beta, los pagos y lo nuevo del 05/10', () => {
    const indice = armarIndice();
    const todo = indice.map((g) => g.texto).join('\n');
    // Nada de la prueba de 14 días, el alta a mano ni "escribinos para cambiar de plan"
    assert.doesNotMatch(todo, /14 días|habilitamos (tu|cada) cuenta|Estamos habilitando|para cambiar de plan escr|Apple Pay|Google Pay/i);
    // El botón de plantillas con el texto real de la app
    assert.doesNotMatch(todo, /Mandar a aprobar las que faltan/);
    assert.match(todo, /Pedir las que faltan/);
    // Lo nuevo, con su guía
    assert.equal(buscarEnLaAyuda('¿cómo elijo qué servicios hace cada profesional?', turnos, true)[0].titulo, 'Qué servicios hace cada profesional');
    assert.equal(buscarEnLaAyuda('el agente no ofrece horarios para reuniones', ventas, true)[0].titulo, 'Días para reuniones');
    assert.ok(!buscarEnLaAyuda('días para reuniones', turnos, true).some((g) => g.titulo === 'Días para reuniones'), 'en turnos no hay reuniones');
    assert.equal(buscarEnLaAyuda('no veo las tareas del dueño', ventas, false)[0].titulo, 'Tareas');
    assert.equal(buscarEnLaAyuda('¿cuántos días de prueba tengo?', ventas, true)[0].titulo, 'Crear tu cuenta');
  });
});
