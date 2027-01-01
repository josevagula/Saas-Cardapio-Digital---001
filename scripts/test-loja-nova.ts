// Tests for tarefa 011 (new restaurant) — run with:
//   npx tsx scripts/test-loja-nova.ts
// No real server: the database is a fake in memory. The order tests bundle the
// real workspaceRepo (it needs Vite's import.meta.env) and hold the requests
// back to choose which one the database gets first.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { claimMenuSlug, cleanMenuSlugInput, normalizeMenuSlug, suggestMenuSlug } from '../src/lib/menuSlug';
import { saveCustomersAdopting } from '../src/lib/syncHelpers';

let passed = 0;
const test = async (name: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    passed++;
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FALHOU - ${name}`);
    throw err;
  }
};
const read = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', 'src', ...p), 'utf8');

function fakeConfigs(rows: any[], fail: { read?: any; write?: any; reread?: any; savedAnyway?: boolean } = {}) {
  const writes: any[] = [];
  const client = {
    from: (table: string) => {
      assert.equal(table, 'visual_configs');
      let found = rows;
      let error = fail.read;
      const query: any = {
        eq: (c: string, v: unknown) => { found = found.filter(r => r[c] === v); return query; },
        neq: (c: string, v: unknown) => { found = found.filter(r => r[c] !== v); return query; },
        limit: () => query,
        abortSignal: async () => (error ? { data: null, error } : { data: found, error: null })
      };
      return {
        select: (columns: string) => { error = columns === 'menu_slug' ? fail.reread : fail.read; return query; },
        upsert: (row: any, options: any) => ({
          abortSignal: async () => {
            assert.equal(options.onConflict, 'user_id');
            if (fail.savedAnyway) rows.find(r => r.user_id === row.user_id).menu_slug = row.menu_slug;
            if (fail.write) return { error: fail.write };
            writes.push(row);
            return { error: null };
          }
        })
      };
    }
  };
  return { client, writes };
}
const signal = new AbortController().signal;
const claim = async (client: any, slug: string) => (await claimMenuSlug(client, 'A', slug, signal)).status;

// The real syncVisualConfig + claimMenuSlug over a fake network. While
// `hold` is on, the database only applies a write when it is released.
async function loadRepo() {
  const src = join(import.meta.dirname, '..', 'src', 'lib');
  const dir = mkdtempSync(join(tmpdir(), 'zushy-loja-nova-'));
  try {
    await build({
      stdin: {
        contents: `export { supabase } from './supabase'; export { syncVisualConfig } from './workspaceRepo'; export { claimMenuSlug } from './menuSlug';`,
        resolveDir: src, loader: 'ts'
      },
      bundle: true, platform: 'node', format: 'cjs', outfile: join(dir, 'repo.cjs'), logLevel: 'error',
      define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'http://supabase.test', VITE_SUPABASE_ANON_KEY: 'chave-falsa' }) }
    });
    const mod: any = await import(pathToFileURL(join(dir, 'repo.cjs')).href);
    return mod.default ?? mod;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function fakeNetwork(row: any | null) {
  const db: { row: any } = { row };
  const held: (() => void)[] = [];
  const net = { db, held, hold: false };
  globalThis.fetch = (async (input: any, init?: any) => {
    const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status });
    if ((init?.method ?? 'GET') === 'GET') return json([]); // no other restaurant has the link
    const sent = JSON.parse(init.body);
    if (net.hold) await new Promise<void>(release => held.push(release));
    db.row = { ...db.row, ...sent };
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  return net;
}
const config = (menuSlug: string, establishmentName = 'Loja'): any => ({ menuSlug, establishmentName, logoUrl: '', bannerUrl: '', primaryColor: '#F97316', fontFamily: 'sans', themeMode: 'dark', phone: '1', address: '', deliveryFee: 0 });

async function main() {
  await test('link: texto vira link válido e só hífens não é link', () => {
    assert.equal(cleanMenuSlugInput('Sushi do'), 'sushi-do');
    assert.equal(cleanMenuSlugInput('sushi-'), 'sushi-', 'dá para digitar o hífen');
    assert.equal(normalizeMenuSlug('sushi-'), 'sushi');
    assert.equal(normalizeMenuSlug('delivery-sushi'), 'delivery-sushi');
    for (const blank of ['', '   ', '---', '!!!', '_']) assert.equal(normalizeMenuSlug(blank), '');
  });

  await test('sugestão a partir do nome da loja', () => {
    assert.equal(suggestMenuSlug('Sushi do Zé'), 'sushi-do-ze');
    assert.equal(suggestMenuSlug('  Açaí & Temaki!  '), 'acai-temaki');
    assert.equal(suggestMenuSlug(''), '');
    assert.equal(suggestMenuSlug('寿司'), '');
    assert.ok(suggestMenuSlug('a'.repeat(39) + ' bcd').length <= 40);
    assert.ok(!suggestMenuSlug('a'.repeat(39) + ' bcd').endsWith('-'));
  });

  await test('link livre: grava só o link, na própria conta', async () => {
    const db = fakeConfigs([{ user_id: 'B', menu_slug: 'outro' }, { user_id: 'C', menu_slug: null }]);
    assert.equal(await claim(db.client, 'sushi'), 'saved');
    assert.deepEqual(db.writes, [{ user_id: 'A', menu_slug: 'sushi' }]);
  });

  await test('link de outra conta: recusa sem gravar; o próprio link não conta', async () => {
    const db = fakeConfigs([{ user_id: 'B', menu_slug: 'sushi' }, { user_id: 'A', menu_slug: 'meu' }]);
    assert.equal(await claim(db.client, 'sushi'), 'taken');
    assert.deepEqual(db.writes, []);
    assert.equal(await claim(db.client, 'meu'), 'saved');
  });

  await test('falhas: sem conferir não grava; regra única do banco vira "já usado"; vazio nunca é gravado', async () => {
    const noRead = fakeConfigs([], { read: { message: 'offline' } });
    assert.equal(await claim(noRead.client, 'sushi'), 'failed');
    assert.deepEqual(noRead.writes, []);
    assert.equal(await claim(fakeConfigs([], { write: { code: '23505' } }).client, 'sushi'), 'taken');
    const db = fakeConfigs([]);
    assert.equal(await claim(db.client, ''), 'failed');
    assert.deepEqual(db.writes, []);
  });

  await test('resposta perdida: relê o link e conta a verdade', async () => {
    const lost = { message: 'TypeError: fetch failed', code: '' };
    const run = (fail: any) => claimMenuSlug(fakeConfigs([{ user_id: 'A', menu_slug: 'antigo' }], { write: lost, ...fail }).client, 'A', 'novo', signal);
    assert.deepEqual(await run({ savedAnyway: true }), { status: 'saved' }, 'gravou, só a resposta se perdeu');
    assert.deepEqual(await run({}), { status: 'failed', current: 'antigo' }, 'não gravou');
    assert.deepEqual(await run({ savedAnyway: true, reread: lost }), { status: 'unconfirmed' }, 'sem como conferir');
    assert.deepEqual(await claimMenuSlug(fakeConfigs([{ user_id: 'A', menu_slug: null }], { write: lost }).client, 'A', 'novo', signal), { status: 'failed', current: '' });
  });

  await test('tela: sem confirmação nunca diz que o link antigo continua valendo', () => {
    const customizer = read('components', 'VisualCustomizer.tsx');
    const message = customizer.match(/case 'unconfirmed':\s*return ([^\n]*)/)![1];
    assert.ok(!/stillValid|keeps|continua valendo/.test(message), message);
    assert.match(customizer, /const stillValid = menuLinkUnconfirmed \? '' :/);
    assert.match(customizer, /const isLinkSaved = !menuLinkUnconfirmed &&/);
  });

  const realFetch = globalThis.fetch;
  const repo = await loadRepo();
  const savePersonalizacao = async (row: any, oldSlug: string, lateOldSave: boolean) => {
    const net = fakeNetwork(row);
    net.hold = lateOldSave;
    const oldSave = repo.syncVisualConfig('A', config(oldSlug)); // the automatic save, with the link from before
    await new Promise(r => setTimeout(r, 20));
    net.hold = false;
    await repo.claimMenuSlug(repo.supabase, 'A', 'novo', signal);
    await repo.syncVisualConfig('A', config('novo')); // the automatic save again, link already on screen
    net.held.forEach(release => release());
    await oldSave;
    return net.db.row;
  };
  for (const late of [false, true]) {
    await test(`link novo fica no banco: gravação automática antiga chega ${late ? 'por último' : 'primeiro'}`, async () => {
      const first = await savePersonalizacao(null, '', late);
      assert.deepEqual([first.menu_slug, first.establishment_name], ['novo', 'Loja'], 'conta nova, sem linha no banco');
      const swapped = await savePersonalizacao({ user_id: 'A', menu_slug: 'antigo' }, 'antigo', late);
      assert.equal(swapped.menu_slug, 'novo', 'troca de link');
    });
  }

  await test('aba antiga salva outra configuração: o link trocado em outro aparelho permanece', async () => {
    for (const staleSlug of ['antigo', '']) {
      const net = fakeNetwork({ user_id: 'A', menu_slug: staleSlug || null });
      await repo.claimMenuSlug(repo.supabase, 'A', 'novo', signal);
      await repo.syncVisualConfig('A', config(staleSlug, 'Nome Novo'));
      assert.deepEqual([net.db.row.menu_slug, net.db.row.establishment_name], ['novo', 'Nome Novo']);
    }
  });
  globalThis.fetch = realFetch;

  await test('cliente sem e-mail: a gravação não leva a coluna; com e-mail, leva', async () => {
    const requests: any[][] = [];
    const client: any = {
      from: () => ({
        select: () => { const q: any = { eq: () => q, limit: async () => ({ data: [], error: null }) }; return q; },
        upsert: async (batch: any[]) => { requests.push(batch); return { error: null }; }
      })
    };
    const people = [
      { id: '1', phone: '1', name: 'Ana', email: '' },
      { id: '2', phone: '2', name: 'Bia', email: 'bia@real.com' }
    ];
    await saveCustomersAdopting(client, 'A', people, () => true, c => ({ id: c.id, name: c.name, email: c.email || null }), () => {});
    assert.deepEqual(requests, [[{ id: '2', name: 'Bia', email: 'bia@real.com' }], [{ id: '1', name: 'Ana' }]]);
  });

  await test('o código não inventa mais link nem e-mail', () => {
    assert.ok(!read('context', 'AppContext.tsx').includes('@exemplo.com'));
    for (const file of ['Sidebar.tsx', 'VisualCustomizer.tsx']) assert.ok(!read('components', file).includes('delivery-sushi'), file);
    assert.ok(!read('lib', 'workspaceRepo.ts').includes('menu_slug:'), 'só claimMenuSlug grava o link');
    for (const file of ['Sidebar.tsx', 'VisualCustomizer.tsx']) assert.ok(!read('components', file).includes('pathname}?menu='), `${file}: link na raiz do site`);
  });

  console.log(`\n${passed} testes passaram.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
