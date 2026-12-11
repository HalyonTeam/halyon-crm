// Una instalación nueva (base vacía, sin datos de nadie) tiene que andar con
// las cuentas de quien instala y nada más. Estas pruebas frenan lo que se
// encontró en la revisión del 10/12/2026 antes de publicar el código:
//  - la primera empresa: los pedidos de acceso y los avisos del Super Admin
//    se guardan a nombre de la empresa de la instalación (WORKSPACE_ID), que en
//    una base nueva no existe hasta que el Super Admin crea la primera;
//  - la casilla del sistema sin servidor por defecto (la contraseña de quien
//    instala no se manda a un proveedor que no eligió);
//  - sin sitio de ayuda configurado no hay links a un sitio ajeno;
//  - no quedan dominios ni cuentas de la instancia original.
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'x';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { baseDescartable } from './base.mjs';

const API = fileURLToPath(new URL('..', import.meta.url));
const CRM = join(API, '..');
const RAIZ = join(CRM, '..');
const ID_INSTALACION = '00000000-0000-0000-0000-000000000001';

describe('instalación nueva · la empresa de quien la opera', () => {
  let db;
  before(async () => { db = await baseDescartable(); });
  after(async () => { await db?.close(); });

  it('una base recién migrada no trae ninguna empresa', async () => {
    const { rows } = await db.query('select count(*)::int as n from public.workspaces');
    assert.equal(rows[0].n, 0);
  });

  it('sin esa empresa, un pedido de acceso no se puede guardar (por eso la primera nace con su id)', async () => {
    const pedido = `insert into public.pending_signups (workspace_id, firebase_uid, email, status) values ('${ID_INSTALACION}', 'uid-1', 'ana@example.com', 'pending')`;
    await assert.rejects(() => db.query(pedido), /foreign key|violates/i);
    await db.query(`insert into public.workspaces (id, name, slug) values ('${ID_INSTALACION}', 'Mi empresa', 'mi-empresa')`);
    await db.query(pedido);
    const { rows } = await db.query('select count(*)::int as n from public.pending_signups');
    assert.equal(rows[0].n, 1);
  });

  it('el alta del Super Admin le da ese id a la primera empresa y uno nuevo a las demás', async () => {
    const codigo = `
      const { WORKSPACE_ID } = await import('./src/config.js');
      const db = await import('./src/db.js');
      const consulta = (hay) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: hay ? { id: WORKSPACE_ID } : null, error: null }) }) }) });
      const { idDelAltaDelSuperAdmin } = await import('./src/services/empresas.js');
      const salida = {};
      db.supabase.from = () => consulta(false);
      salida.primera = await idDelAltaDelSuperAdmin();
      db.supabase.from = () => consulta(true);
      salida.siguiente = await idDelAltaDelSuperAdmin();
      console.log(JSON.stringify({ ...salida, id: WORKSPACE_ID }));`;
    const env = { PATH: process.env.PATH, SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_KEY: 'x' };
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: API, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const x = JSON.parse(r.stdout.trim().split('\n').at(-1));
    assert.equal(x.id, ID_INSTALACION, 'sin WORKSPACE_ID en las variables, el id de siempre');
    assert.equal(x.primera, ID_INSTALACION);
    assert.equal(x.siguiente, null);
  });
});

describe('instalación nueva · nada apunta a la instancia original', () => {
  const correr = (codigo, variables = {}) => {
    const env = { PATH: process.env.PATH, SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_KEY: 'x', ...variables };
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: API, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').at(-1));
  };

  it('la casilla del sistema no tiene servidor por defecto: sin el suyo, no está configurada', () => {
    const codigo = `
      const { proveedorDeMail, emailConfigStatus } = await import('./src/lib/email.js');
      console.log(JSON.stringify({ proveedor: proveedorDeMail(), estado: emailConfigStatus() }));`;
    const sin = correr(codigo, { INFO_EMAIL_USER: 'avisos@example.com', INFO_EMAIL_PASSWORD: 'x' });
    assert.equal(sin.proveedor.listo, false);
    assert.deepEqual(sin.proveedor.falta, ['INFO_EMAIL_SMTP_HOST']);
    assert.equal(sin.estado.configured, false);
    assert.equal(sin.estado.smtp_host, null);
    assert.equal(sin.estado.imap_host, null);
    const con = correr(codigo, { INFO_EMAIL_USER: 'avisos@example.com', INFO_EMAIL_PASSWORD: 'x', INFO_EMAIL_SMTP_HOST: 'smtp.example.com' });
    assert.equal(con.proveedor.listo, true);
    assert.equal(con.estado.smtp_host, 'smtp.example.com');
  });

  it('sin INFO_EMAIL_IMAP_HOST la casilla del sistema manda pero no lee', () => {
    const codigo = `
      const { WORKSPACE_ID } = await import('./src/config.js');
      const { usaCasillaDeHalyon } = await import('./src/lib/email-sync.js');
      console.log(JSON.stringify({ lee: usaCasillaDeHalyon(WORKSPACE_ID) }));`;
    const base = { INFO_EMAIL_USER: 'avisos@example.com', INFO_EMAIL_PASSWORD: 'x', INFO_EMAIL_SMTP_HOST: 'smtp.example.com' };
    assert.equal(correr(codigo, base).lee, false);
    assert.equal(correr(codigo, { ...base, INFO_EMAIL_IMAP_HOST: 'imap.example.com' }).lee, true);
    assert.equal(correr(codigo, { ...base, INFO_EMAIL_IMAP_HOST: 'imap.example.com', INFO_EMAIL_LEER: 'off' }).lee, false);
  });

  it('sin MARCA_AYUDA no hay links a la guía; con ella, salen de ese sitio', () => {
    const codigo = `
      const { MARCA } = await import('./src/config.js');
      const { buscarEnLaAyuda } = await import('./src/services/pipo-guia.js');
      const guias = buscarEnLaAyuda('conectar whatsapp', { plantillas: ['turnos'] }, true);
      console.log(JSON.stringify({ ayuda: MARCA.ayuda, cuantas: guias.length, links: guias.map((g) => g.link) }));`;
    const sin = correr(codigo);
    assert.equal(sin.ayuda, '');
    assert.ok(sin.cuantas > 0, 'Pipo igual encuentra las guías que trae adentro');
    assert.ok(sin.links.every((l) => l === null));
    const con = correr(codigo, { MARCA_AYUDA: 'https://ayuda.example.com/' });
    assert.ok(con.links.every((l) => l.startsWith('https://ayuda.example.com/')));
  });

  it('en el código, las guías y la instalación no quedan dominios ni cuentas de la instancia original', () => {
    // Lo único de Halyon Team que queda es la atribución que pide la licencia (config.js y marca.ts)
    // y los papeles de la raíz (README, MARCA, ATRIBUCION…), que hablan del proyecto.
    const PROPIOS = /demo\.halyon\.team|ayuda\.halyon\.app|api\.halyon\.team|crm\.halyon\.team|app\.halyon\.app|info@halyon\.team|hola@halyon\.team|nexostudio|nexo-studio/;
    const FUERA = /node_modules|\/dist\/|\/test\/|\/test-base\/|\.test\.[a-z]+$|pnpm-lock\.yaml$|\/migrations\/|\/public\//;
    const archivos = (dir) =>
      readdirSync(dir).flatMap((f) => {
        const ruta = join(dir, f);
        if (FUERA.test(ruta) || f === 'node_modules' || f === 'dist' || f === '.git') return [];
        return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(js|mjs|ts|tsx|json|md|yml|yaml|html|example)$|Caddyfile$|Dockerfile$/.test(f) ? [ruta] : [];
      });
    const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const con = archivos(RAIZ)
      .filter((f) => PROPIOS.test(sinComentarios(readFileSync(f, 'utf8'))))
      .map((f) => f.slice(RAIZ.length + 1));
    assert.deepEqual(con, []);
  });

  // 10/12/2026 (pedido de Maxi): tampoco en comentarios, pruebas ni migraciones. No se nombra ningún
  // subdominio, casilla, base ni proyecto de la instancia original; y adentro del código (crm/) el
  // dominio a secas aparece solo en la atribución que pide la licencia. Los papeles de la raíz
  // (README, MARCA, SECURITY…) sí hablan del proyecto y de su versión en la nube.
  it('no queda ningún subdominio, casilla ni proyecto de la instancia original, ni en comentarios ni en pruebas', () => {
    const PROPIOS = /[a-z0-9-]+\.halyon\.(team|app)|@halyon\.(team|app)|nexo-?studio/i;
    const DOMINIO = /halyon\.(team|app)/i;
    const SOLO_ATRIBUCION = ['crm/api/src/config.js', 'crm/app/src/lib/marca.test.ts', 'crm/app/src/lib/marca.ts'];
    const todos = (dir) =>
      readdirSync(dir).flatMap((f) => {
        if (['node_modules', 'dist', '.git', 'pnpm-lock.yaml'].includes(f)) return [];
        const ruta = join(dir, f);
        return statSync(ruta).isDirectory() ? todos(ruta) : /\.(js|mjs|ts|tsx|json|md|yml|yaml|html|sql|sh|toml|example)$|Caddyfile$|Dockerfile$/.test(f) ? [ruta] : [];
      });
    // Esta prueba no se revisa a sí misma: tiene que nombrar lo que busca
    const ESTA = 'crm/api/test-base/instalacion-nueva.test.mjs';
    const textos = todos(RAIZ).map((f) => [f.slice(RAIZ.length + 1), readFileSync(f, 'utf8')]).filter(([f]) => f !== ESTA);
    const conPropios = textos.filter(([, t]) => PROPIOS.test(t)).map(([f]) => f);
    assert.deepEqual(conPropios, [], 'subdominios, casillas o proyectos de la instancia original');
    const conDominio = textos.filter(([f, t]) => f.startsWith('crm/') && DOMINIO.test(t)).map(([f]) => f).sort();
    assert.deepEqual(conDominio, SOLO_ATRIBUCION, 'en el código, el dominio va solo en la atribución');
  });

  // 10/12/2026: quien instala le pone su nombre con MARCA_NOMBRE. Un texto con el nombre fijo (un mail,
  // lo que dice Pipo, una nota del Super Admin) seguiría diciendo «Halyon» en una instalación ajena.
  // No cuentan los nombres de funciones (esDeHalyon) ni los encabezados técnicos (X-Halyon-…).
  it('ningún texto de la API nombra la marca a mano: sale de MARCA (config.js)', () => {
    const archivos = (dir) =>
      readdirSync(dir).flatMap((f) => {
        const ruta = join(dir, f);
        return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(js|mjs)$/.test(f) ? [ruta] : [];
      });
    const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const con = archivos(join(API, 'src'))
      .filter((f) => !f.endsWith('src/config.js'))
      .filter((f) => /(?<![A-Za-z-])Halyon(?![A-Za-z-])/.test(sinComentarios(readFileSync(f, 'utf8'))))
      .map((f) => f.slice(API.length));
    assert.deepEqual(con, []);
  });
});
