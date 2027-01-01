// Tests for tarefa 011 (new restaurant) — run with:
//   npx tsx scripts/test-loja-nova.ts
// No real server: the database is a fake in memory.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

function fakeConfigs(rows: any[], fail: { read?: any; write?: any } = {}) {
  const writes: any[] = [];
  const client = {
    from: (table: string) => {
      assert.equal(table, 'visual_configs');
      let found = rows;
      const query: any = {
        eq: (c: string, v: unknown) => { found = found.filter(r => r[c] === v); return query; },
        neq: (c: string, v: unknown) => { found = found.filter(r => r[c] !== v); return query; },
        limit: () => query,
        abortSignal: async () => (fail.read ? { data: null, error: fail.read } : { data: found, error: null })
      };
      return {
        select: () => query,
        upsert: (row: any, options: any) => ({
          abortSignal: async () => {
            assert.equal(options.onConflict, 'user_id');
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
    assert.equal(await claimMenuSlug(db.client, 'A', 'sushi', signal), 'saved');
    assert.deepEqual(db.writes, [{ user_id: 'A', menu_slug: 'sushi' }]);
  });

  await test('link de outra conta: recusa sem gravar; o próprio link não conta', async () => {
    const db = fakeConfigs([{ user_id: 'B', menu_slug: 'sushi' }, { user_id: 'A', menu_slug: 'meu' }]);
    assert.equal(await claimMenuSlug(db.client, 'A', 'sushi', signal), 'taken');
    assert.deepEqual(db.writes, []);
    assert.equal(await claimMenuSlug(db.client, 'A', 'meu', signal), 'saved');
  });

  await test('falhas: sem conferir não grava; regra única do banco vira "já usado"; vazio nunca é gravado', async () => {
    const noRead = fakeConfigs([], { read: { message: 'offline' } });
    assert.equal(await claimMenuSlug(noRead.client, 'A', 'sushi', signal), 'failed');
    assert.deepEqual(noRead.writes, []);
    assert.equal(await claimMenuSlug(fakeConfigs([], { write: { code: '23505' } }).client, 'A', 'sushi', signal), 'taken');
    assert.equal(await claimMenuSlug(fakeConfigs([], { write: { code: '500' } }).client, 'A', 'sushi', signal), 'failed');
    const db = fakeConfigs([]);
    assert.equal(await claimMenuSlug(db.client, 'A', '', signal), 'failed');
    assert.deepEqual(db.writes, []);
  });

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
    assert.match(read('lib', 'workspaceRepo.ts'), /menu_slug: v\.menuSlug \|\| null/);
  });

  console.log(`\n${passed} testes passaram.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
