#!/usr/bin/env node
/**
 * Auditoría estática de queries Supabase — mitigación temporal hasta migrar a RLS.
 *
 * Recorre los archivos del backend y reporta queries `supabase.from(...)` que no
 * tienen `.eq('workspace_id', ...)` en su cadena. Útil para detectar leaks
 * multi-tenant antes de mergear cambios.
 *
 * Uso:
 *   node scripts/audit-queries.mjs                 # auditoría completa
 *   node scripts/audit-queries.mjs --quiet         # solo errores (sin pretty)
 *
 * Exit code: 0 si no hay queries problemáticas, 1 si hay (CI puede gatillar).
 *
 * Tablas excluidas (sin workspace_id por diseño):
 *   - workspaces (la tabla raíz)
 *   - team_members en lookups por firebase_uid (se filtra por uid)
 *   - tenant_modules / modules en consultas globales del operador
 *   - ai_calls_log / agent_runs si se filtran por workspace adentro
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = join(__filename, '../..');
const SRC = join(ROOT, 'src');

// Tablas que LEGÍTIMAMENTE no llevan workspace_id en el .eq
const TABLES_EXEMPT = new Set([
  'workspaces',           // tabla raíz, el filtro es por id
  'team_members',         // se filtra por firebase_uid en resolveWorkspace
  'integrations',         // findWorkspaceBy* lookups por config (resuelven ws desde ahí)
  'mensajes',             // ojo: SÍ debería tener workspace_id, validar en otro check
]);

// Tablas donde queremos exigir workspace_id (allowlist proactiva)
const TABLES_MUST_SCOPE = [
  'contacts', 'leads', 'projects', 'tasks',
  'mensajes', 'snippets', 'ai_settings',
  'appointments', 'services', 'staff_members',
  'tenant_modules',
  'agent_configs', 'agent_runs', 'usage_events',
];

function listJsFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) listJsFiles(p, acc);
    else if (/\.(js|mjs)$/.test(entry)) acc.push(p);
  }
  return acc;
}

/**
 * Encuentra usos del patrón supabase.from('TABLE') y devuelve el "fragmento" de
 * chain hasta el siguiente await/return/punto-y-coma de nivel superior.
 * Simple heurística: trabaja a nivel de strings, no AST.
 */
function findQueries(source) {
  const queries = [];
  const re = /supabase\s*\n?\s*\.from\(['"`]([^'"`]+)['"`]\)/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const table = m[1];
    const startIdx = m.index;
    // Capturar hasta cerrar la cadena: heurística por balanced parens / await
    let i = re.lastIndex;
    let depth = 0;
    while (i < source.length) {
      const ch = source[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      // Cortar en ; o newline tras .single()/.maybeSingle()/.then() en depth 0
      if (depth < 0) break;
      if (depth === 0 && ch === ';') break;
      if (depth === 0 && ch === '\n' && /\}|then|catch|=|return|await/.test(source.slice(Math.max(0, i - 20), i))) {
        // permite multi-línea — solo corta si la próxima línea NO arranca con un dot
        const rest = source.slice(i + 1).trimStart();
        if (!rest.startsWith('.')) break;
      }
      i++;
    }
    const chain = source.slice(startIdx, i);
    // Línea aproximada
    const lineNum = source.slice(0, startIdx).split('\n').length;
    queries.push({ table, chain, lineNum });
  }
  return queries;
}

function lacksWorkspaceFilter(chain) {
  // .insert() / .upsert() OK si el objeto del body incluye workspace_id:
  // (el filtro multi-tenant se enforza al INSERTAR, no al filtrar).
  const isWrite = /\.(insert|upsert)\s*\(/.test(chain);
  if (isWrite && /\bworkspace_id\b/.test(chain)) return false;
  // Para select/update/delete: exige .eq('workspace_id', ...).
  return !/\.eq\(\s*['"`]workspace_id['"`]/.test(chain);
}

function lacksIdEqOnly(chain) {
  // Si filtra por .eq('id', ...) sin workspace_id (y no es insert/upsert), suspect.
  if (/\.(insert|upsert)\s*\(/.test(chain)) return false;
  return /\.eq\(\s*['"`]id['"`]/.test(chain) && lacksWorkspaceFilter(chain);
}

const quiet = process.argv.includes('--quiet');

const files = listJsFiles(SRC);
let errors = 0;
let warnings = 0;

for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const queries = findQueries(source);
  const rel = relative(ROOT, file);

  for (const q of queries) {
    if (TABLES_EXEMPT.has(q.table)) {
      // Estas tablas tienen sus propias reglas — chequeos específicos aparte
      if (q.table === 'mensajes' && lacksWorkspaceFilter(q.chain)) {
        // Es excepción del exempt: mensajes DEBE filtrarse por workspace_id casi siempre.
        // Permitimos solo si filtra por external_id (update de estado) o similar.
        if (!/\.eq\(\s*['"`]external_id['"`]/.test(q.chain)) {
          errors++;
          console.error(`❌ ${rel}:${q.lineNum} — from('mensajes') sin .eq('workspace_id') ni .eq('external_id')`);
        }
      }
      continue;
    }

    if (TABLES_MUST_SCOPE.includes(q.table)) {
      if (lacksWorkspaceFilter(q.chain)) {
        errors++;
        console.error(`❌ ${rel}:${q.lineNum} — from('${q.table}') sin .eq('workspace_id')`);
        if (!quiet) {
          const preview = q.chain.replace(/\s+/g, ' ').slice(0, 200);
          console.error(`     ${preview}...`);
        }
        continue;
      }
    }

    if (lacksIdEqOnly(q.chain)) {
      warnings++;
      if (!quiet) {
        console.warn(`⚠️  ${rel}:${q.lineNum} — from('${q.table}') filtra por id pero no por workspace_id`);
      }
    }
  }
}

console.log('');
console.log(`Auditoría completa: ${errors} errores, ${warnings} warnings`);
console.log(`Archivos analizados: ${files.length}`);
console.log('');
if (errors > 0) {
  console.error('FALLÓ — corregí los handlers que faltan filtros de workspace_id.');
  process.exit(1);
}
console.log('OK — todas las queries críticas filtran por workspace_id.');
