// ON6 · El nombre comercial y los dominios salen de un solo lugar: MARCA,
// APP_URL, PAGINAS_URL y compañía en src/config.js (con variables). Maxi
// todavía está eligiendo el nombre final: si alguien vuelve a escribir
// "Halyon CRM", el mail de soporte o un dominio de Halyon en el resto de la API,
// esta prueba lo frena. (Los comentarios no cuentan.)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const API = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(API, 'src');
const archivos = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? archivos(join(dir, f)) : f.endsWith('.js') ? [join(dir, f)] : []));
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const ESCRITOS = /Halyon CRM|info@halyon\.team|hola@halyon\.team|https?:\/\/(?:crm\.|api\.)?halyon\.(?:team|app)/;

describe('marca y dominios en un solo lugar (ON6)', () => {
  it('fuera de config.js no quedan el nombre, el soporte ni los dominios escritos', () => {
    const con = archivos(SRC)
      .filter((f) => !f.endsWith('/config.js'))
      .filter((f) => ESCRITOS.test(sinComentarios(readFileSync(f, 'utf8'))))
      .map((f) => f.slice(SRC.length + 1));
    assert.deepEqual(con, []);
  });

  it('"Halyon" suelto en un texto para el cliente también sale de la marca; "Escribinos" dice a dónde (pasada final de la etapa 5)', () => {
    const SUELTOS = /app de Halyon|a Halyon por mail|avisamos a Halyon|si Halyon amplía|'Soporte Halyon'|\?\? 'Halyon'|: 'Halyon'\)|Escribinos para (reactivarlo|sumar más|revisarlo)|necesitás más, escribinos\./;
    const con = archivos(SRC)
      .filter((f) => !f.endsWith('/config.js'))
      .filter((f) => SUELTOS.test(sinComentarios(readFileSync(f, 'utf8'))))
      .map((f) => f.slice(SRC.length + 1));
    assert.deepEqual(con, []);
  });

  it('con las variables se cambian el nombre, el soporte y los dominios, y los mails los usan', () => {
    const codigo = `
      const { MARCA, PAGINAS_URL, DIRECCIONES } = await import('./src/config.js');
      const { ejemploDe } = await import('./src/lib/mail-plantillas.js');
      const m = ejemploDe('link_entrar');
      console.log(JSON.stringify({ nombre: MARCA.nombre, corto: MARCA.nombreCorto, soporte: MARCA.soporte, dominio: MARCA.dominio, paginas: PAGINAS_URL, app: DIRECCIONES.app, asunto: m.subject, texto: m.text }));`;
    const env = { PATH: process.env.PATH, MARCA_NOMBRE: 'Turnito', MARCA_NOMBRE_CORTO: 'Turnito', MARCA_SOPORTE: 'Hola@Turnito.app', MARCA_URL_EMPRESA: 'https://turnito.app', APP_URL: 'https://turnito.app/', PAGINAS_URL: 'https://turnito.app' };
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: API, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const x = JSON.parse(r.stdout.trim().split('\n').at(-1));
    assert.equal(x.nombre, 'Turnito');
    assert.equal(x.soporte, 'hola@turnito.app');
    assert.equal(x.dominio, 'turnito.app');
    assert.equal(x.paginas, 'https://turnito.app');
    assert.equal(x.app, 'https://turnito.app', 'sin la barra del final');
    assert.equal(x.asunto, 'Tu link para entrar a Turnito');
    assert.match(x.texto, /hola@turnito\.app/);
    assert.doesNotMatch(x.texto, /Halyon CRM/);
  });

  it('sin variables quedan los valores de hoy', async () => {
    const { MARCA } = await import('../src/config.js');
    if (process.env.MARCA_NOMBRE) return;
    assert.equal(MARCA.nombre, 'Halyon');
    // La empresa y su web salen de la instalación: ninguna instalación queda firmando como Halyon Team
    assert.equal(MARCA.empresa, 'Halyon');
    assert.doesNotMatch(MARCA.urlEmpresa, /halyon\.team/);
    assert.doesNotMatch(MARCA.dominio, /halyon\.team/);
    assert.equal(MARCA.soporte, 'soporte@example.com');
    // Sin datos personales por defecto: ni firma, ni WhatsApp, ni redes
    assert.equal(MARCA.firma.nombre, '');
    assert.equal(MARCA.whatsapp, '');
    assert.deepEqual(MARCA.redes, []);
  });
  it('el pie "Desarrollado por Halyon Team" queda aunque se cambie la empresa (atribución de la licencia)', () => {
    const codigo = `
      const { ejemploDe } = await import('./src/lib/mail-plantillas.js');
      console.log(JSON.stringify({ html: ejemploDe('link_entrar').html }));`;
    const env = { PATH: process.env.PATH, MARCA_EMPRESA: 'Otra Empresa', MARCA_URL_EMPRESA: 'https://otra.example', SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_KEY: 'x' };
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: API, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const { html } = JSON.parse(r.stdout.trim().split('\n').at(-1));
    assert.match(html, /Desarrollado por <a href="https:\/\/halyon\.team"[^>]*>Halyon Team<\/a>/);
    assert.doesNotMatch(html, /Desarrollado por <a[^>]*>Otra Empresa/);
  });
});
