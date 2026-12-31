// Tests for the categories/coupons/customers saves (tarefa 004) — run with:
//   npx tsx scripts/test-sync.ts
//
// No database: a fake Supabase client records every call. Proves that an
// empty or partial local list never deletes anything, that a delete only
// ever targets keys the owner explicitly removed (always user_id + a
// non-empty `in` of at most 100), that customers are read past the 1000-row
// cap without repeats, and that save state from another account or from the
// Demonstração is never applied.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  createSyncState,
  resetSyncState,
  enqueueTableSync,
  runTableSync,
  syncChangedRows,
  fetchAllPages,
  DELETE_BATCH_SIZE,
  type SyncState
} from '../src/lib/syncHelpers';
import * as formatters from '../src/utils/formatters';

// ---------- fake Supabase ----------
type Call = { table: string; op: 'delete' | 'upsert'; eq: [string, unknown][]; inFilter: [string, unknown[]] | null; rows?: any[]; onConflict?: string };
const allCalls: Call[] = [];

function makeFakeClient(opts: { failOn?: (c: Call) => boolean } = {}) {
  const calls: Call[] = [];
  const finish = (c: Call) => {
    calls.push(c);
    allCalls.push(c);
    const failed = opts.failOn?.(c);
    return Promise.resolve({ error: failed ? { message: 'falha simulada', details: 'Key (user_id, phone)=(u, 11999999999)' } : null });
  };
  const client = {
    from(table: string) {
      return {
        delete() {
          const c: Call = { table, op: 'delete', eq: [], inFilter: null };
          const b: any = {
            eq(col: string, v: unknown) { c.eq.push([col, v]); return b; },
            in(col: string, vals: unknown[]) { c.inFilter = [col, [...vals]]; return b; },
            then(res: any, rej: any) { return finish(c).then(res, rej); }
          };
          return b;
        },
        upsert(rows: any[], o: { onConflict: string }) {
          const c: Call = { table, op: 'upsert', eq: [], inFilter: null, rows, onConflict: o.onConflict };
          return finish(c);
        }
      };
    }
  };
  return { client, calls };
}

let passed = 0;
const test = async (name: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
};

type Cat = { id: string; name: string };
type Cup = { code: string; value: number };
const catKey = (c: Cat) => c.id;
const cupKey = (c: Cup) => c.code;
const USER_A = 'user-a';
const USER_B = 'user-b';

// Same wiring as workspaceRepo's syncCategories/syncCoupons/syncCustomers.
const saveCats = (client: any, userId: string) => (changed: Cat[], removed: string[]) =>
  syncChangedRows(client, 'categories', userId, changed.map(c => ({ ...c, user_id: userId })), 'id', 'id', removed);
const saveCups = (client: any, userId: string) => (changed: Cup[], removed: string[]) =>
  syncChangedRows(client, 'coupons', userId, changed.map(c => ({ ...c, user_id: userId })), 'user_id,code', 'code', removed);
const saveCustomers = (client: any, userId: string) => (changed: Cat[]) =>
  syncChangedRows(client, 'customers', userId, changed.map(c => ({ ...c, user_id: userId })), 'id', 'id', []);

const loaded = (n: number, prefix = 'cat'): Cat[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, name: `N${i}` }));

async function main() {
  console.log('test-sync');

  await test('lista local vazia + nada excluído: zero delete, zero upsert', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cat>();
    resetSyncState(st, USER_A, loaded(3), catKey);
    await runTableSync(st, USER_A, [], catKey, saveCats(client, USER_A));
    assert.equal(calls.length, 0);
    // e ainda com estado nunca carregado (Map vazio)
    const st2 = createSyncState<Cat>();
    resetSyncState(st2, USER_A, [], catKey);
    await runTableSync(st2, USER_A, [], catKey, saveCats(client, USER_A));
    assert.equal(calls.length, 0);
  });

  await test('lista parcial (3 salvos, 1 na tela): nenhum delete', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cup>();
    const db: Cup[] = [{ code: 'A', value: 1 }, { code: 'B', value: 2 }, { code: 'C', value: 3 }];
    resetSyncState(st, USER_A, db, cupKey);
    await runTableSync(st, USER_A, [db[0]], cupKey, saveCups(client, USER_A));
    assert.equal(calls.filter(c => c.op === 'delete').length, 0);
    assert.equal(calls.length, 0);
  });

  await test('excluir 1: exatamente 1 delete com eq(user_id) e in(id, [essa])', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cat>();
    const db = loaded(3);
    resetSyncState(st, USER_A, db, catKey);
    st.pendingRemoved.add('cat-1');
    const local = db.filter(c => c.id !== 'cat-1');
    await runTableSync(st, USER_A, local, catKey, saveCats(client, USER_A), { resendAllOnReorder: true });
    const dels = calls.filter(c => c.op === 'delete');
    assert.equal(dels.length, 1);
    assert.deepEqual(dels[0].eq, [['user_id', USER_A]]);
    assert.deepEqual(dels[0].inFilter, ['id', ['cat-1']]);
    assert.equal(st.pendingRemoved.size, 0, 'sai do Set só depois do delete confirmado');
    assert.equal(st.synced.has('cat-1'), false);
  });

  await test('criar/editar: só o que mudou vai no upsert', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cup>();
    const db: Cup[] = [{ code: 'A', value: 1 }, { code: 'B', value: 2 }];
    resetSyncState(st, USER_A, db, cupKey);
    const edited = { code: 'B', value: 5 };
    const created = { code: 'NOVO', value: 9 };
    await runTableSync(st, USER_A, [created, db[0], edited], cupKey, saveCups(client, USER_A));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].op, 'upsert');
    assert.equal(calls[0].onConflict, 'user_id,code');
    assert.deepEqual(calls[0].rows!.map(r => r.code).sort(), ['B', 'NOVO']);
    assert.ok(calls[0].rows!.every(r => r.user_id === USER_A));
  });

  await test('cupom excluído e recriado com o mesmo código: não apaga, faz upsert', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cup>();
    resetSyncState(st, USER_A, [{ code: 'PROMO10', value: 10 }], cupKey);
    st.pendingRemoved.add('PROMO10');
    const recreated = { code: 'PROMO10', value: 15 };
    await runTableSync(st, USER_A, [recreated], cupKey, saveCups(client, USER_A));
    assert.equal(calls.filter(c => c.op === 'delete').length, 0);
    assert.deepEqual(calls.filter(c => c.op === 'upsert')[0].rows!.map(r => r.value), [15]);
  });

  await test('250 exclusões: 3 deletes em lotes <= 100', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cat>();
    const db = loaded(300);
    resetSyncState(st, USER_A, db, catKey);
    db.slice(0, 250).forEach(c => st.pendingRemoved.add(c.id));
    await runTableSync(st, USER_A, db.slice(250), catKey, saveCats(client, USER_A));
    const dels = calls.filter(c => c.op === 'delete');
    assert.equal(dels.length, 3);
    assert.deepEqual(dels.map(d => d.inFilter![1].length), [100, 100, 50]);
    assert.equal(new Set(dels.flatMap(d => d.inFilter![1])).size, 250);
  });

  await test('falha no meio: Map e Set ficam como estavam (nada marcado como salvo)', async () => {
    let n = 0;
    const { client } = makeFakeClient({ failOn: c => c.op === 'delete' && ++n === 2 });
    const st = createSyncState<Cat>();
    const db = loaded(150);
    resetSyncState(st, USER_A, db, catKey);
    db.slice(0, 150).forEach(c => st.pendingRemoved.add(c.id));
    const created = { id: 'cat-new', name: 'x' };
    await assert.rejects(runTableSync(st, USER_A, [created], catKey, saveCats(client, USER_A)), (e: Error) => {
      assert.ok(!e.message.includes('11999999999'), 'mensagem de erro sem telefone/details');
      return true;
    });
    assert.equal(st.pendingRemoved.size, 150);
    assert.equal(st.synced.has('cat-new'), false);
  });

  await test('edição durante o save: Map guarda o objeto enviado, a edição nova sai no próximo', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cup>();
    resetSyncState(st, USER_A, [], cupKey);
    const v1 = { code: 'X', value: 1 };
    const p1 = enqueueTableSync(st, USER_A, [v1], cupKey, saveCups(client, USER_A));
    const v2 = { code: 'X', value: 2 };
    const p2 = enqueueTableSync(st, USER_A, [v2], cupKey, saveCups(client, USER_A));
    await Promise.all([p1, p2]);
    assert.deepEqual(calls.map(c => c.rows![0].value), [1, 2]);
    assert.equal(st.synced.get('X'), v2);
  });

  await test('clientes: nunca há delete, mesmo com lista vazia', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cat>();
    resetSyncState(st, USER_A, loaded(5, 'cust'), catKey);
    st.pendingRemoved.add('cust-0'); // nem se alguém anotasse por engano
    await runTableSync(st, USER_A, [], catKey, (changed) => saveCustomers(client, USER_A)(changed));
    assert.equal(calls.filter(c => c.op === 'delete').length, 0);
  });

  await test('troca de conta: Set/Map antigos não são aplicados na conta nova', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cup>();
    resetSyncState(st, USER_A, [{ code: 'PROMO10', value: 10 }], cupKey);
    st.pendingRemoved.add('PROMO10');
    // portão fecha (troca de conta): zera e fica sem dono
    resetSyncState(st, null, [], cupKey);
    assert.equal(st.pendingRemoved.size, 0);
    assert.equal(st.synced.size, 0);
    await runTableSync(st, USER_B, [], cupKey, saveCups(client, USER_B));
    assert.equal(calls.length, 0, 'sem dono: sync pulado');
    // estado de A sem reset (dono A), chamado com B: pulado
    const stA = createSyncState<Cup>();
    resetSyncState(stA, USER_A, [{ code: 'PROMO10', value: 10 }], cupKey);
    stA.pendingRemoved.add('PROMO10');
    await runTableSync(stA, USER_B, [{ code: 'Y', value: 1 }], cupKey, saveCups(client, USER_B));
    assert.equal(calls.length, 0, 'dono diferente: sync pulado');
    // carga da conta B: nada pendente
    resetSyncState(st, USER_B, [{ code: 'PROMO10', value: 99 }], cupKey);
    assert.equal(st.pendingRemoved.size, 0);
  });

  await test('Demonstração: zera e não salva dados de exemplo na conta logada', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cat>();
    resetSyncState(st, USER_A, loaded(3), catKey);
    st.pendingRemoved.add('cat-2');
    resetSyncState(st, null, [], catKey); // enterDemoMode
    assert.equal(st.synced.size + st.pendingRemoved.size, 0);
    // volta ao painel sem recarregar (isDemoMode=false, mesmo userId): listas com dados de exemplo
    await runTableSync(st, USER_A, loaded(4, 'demo'), catKey, saveCats(client, USER_A));
    assert.equal(calls.length, 0);
  });

  await test('save em andamento durante reset não grava no estado novo', async () => {
    const { client } = makeFakeClient();
    const st = createSyncState<Cat>();
    resetSyncState(st, USER_A, [], catKey);
    const item = { id: 'cat-x', name: 'x' };
    const p = runTableSync(st, USER_A, [item], catKey, async (ch, rm) => {
      resetSyncState(st, USER_B, [], catKey); // troca de conta no meio
      await saveCats(client, USER_A)(ch, rm);
    });
    await p;
    assert.equal(st.ownerId, USER_B);
    assert.equal(st.synced.size, 0);
  });

  await test('categorias: reordenar reenvia todas (mantém o comportamento antigo)', async () => {
    const { client, calls } = makeFakeClient();
    const st = createSyncState<Cat>();
    const db = loaded(3);
    resetSyncState(st, USER_A, db, catKey);
    await runTableSync(st, USER_A, [db[1], db[0], db[2]], catKey, saveCats(client, USER_A), { resendAllOnReorder: true });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].rows!.map(r => r.id), ['cat-1', 'cat-0', 'cat-2']);
    calls.length = 0;
    await runTableSync(st, USER_A, [db[1], db[0], db[2]], catKey, saveCats(client, USER_A), { resendAllOnReorder: true });
    assert.equal(calls.length, 0, 'mesma ordem: nada a salvar');
  });

  await test('código de cupom com aspas ou barra é recusado antes do banco', async () => {
    const { client, calls } = makeFakeClient();
    await assert.rejects(syncChangedRows(client, 'coupons', USER_A, [], 'user_id,code', 'code', ['X","Y']));
    await assert.rejects(syncChangedRows(client, 'coupons', USER_A, [], 'user_id,code', 'code', ['A\\B']));
    await assert.rejects(syncChangedRows(client, 'coupons', USER_A, [], 'user_id,code', 'code', ['']));
    assert.equal(calls.length, 0);
    const re = /^[A-Z0-9_-]{1,30}$/; // mesma regra do CouponsManager
    assert.ok(re.test('PROMO_10-OFF'));
    assert.ok(!re.test('X","Y') && !re.test('PROMOÇÃO') && !re.test('A'.repeat(31)));
  });

  // ---------- paginação ----------
  const table = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `cust-${i}` }));
  const fakePager = (rows: { id: string }[], maxRows: number, onPage?: (from: number) => void) =>
    async (from: number, to: number) => {
      onPage?.(from);
      return { data: rows.slice(from, Math.min(to + 1, from + maxRows)), error: null };
    };

  await test('paginação: 2500 clientes com max_rows 1000 e 500, sem repetidos', async () => {
    for (const maxRows of [1000, 500]) {
      const rows = table(2500);
      const got = await fetchAllPages(fakePager(rows, maxRows), 1000);
      assert.equal(got.length, 2500, `max_rows ${maxRows}`);
      assert.equal(new Set(got.map(r => r.id)).size, 2500);
    }
  });

  await test('paginação: linha nova no meio da leitura não gera repetido', async () => {
    const rows = table(1500);
    const got = await fetchAllPages(fakePager(rows, 1000, from => {
      if (from === 1000) rows.unshift({ id: 'cust-novo' }); // desloca as páginas
    }), 1000);
    assert.equal(new Set(got.map(r => r.id)).size, got.length);
  });

  await test('paginação: teto de páginas lança erro (não devolve lista parcial)', async () => {
    await assert.rejects(fetchAllPages(fakePager(table(5000), 1000), 1000, 3), /páginas/);
  });

  await test('paginação: erro em qualquer página falha a leitura inteira', async () => {
    let n = 0;
    await assert.rejects(fetchAllPages(async (from, to) => {
      if (++n === 2) return { data: null, error: { message: 'timeout' } };
      return { data: table(3000).slice(from, to + 1), error: null };
    }), /timeout/);
  });

  // ---------- id de cliente novo ----------
  // O save manda só a linha nova com on conflict (id): um id repetido grava por
  // cima do cliente antigo, sem erro. As expressões de id saem do AppContext de
  // verdade, para o teste falhar se alguém voltar a sortear cust-<100..999>.
  const appContext = readFileSync(join(import.meta.dirname, '..', 'src', 'context', 'AppContext.tsx'), 'utf8');
  const idExprs = [...appContext.matchAll(/const newCust: CustomerInfo = \{\s*id: (.+),\r?\n/g)].map(m => m[1]);
  const newCustomerId = (formatters as Record<string, unknown>).newCustomerId as (() => string) | undefined;
  const makeId = (expr: string): string => new Function('newCustomerId', `return ${expr}`)(newCustomerId);

  await test('cliente novo não grava por cima de cliente antigo, mesmo com o sorteio repetido', async () => {
    assert.equal(idExprs.length, 3, 'pontos do AppContext que criam cliente');
    const realRandom = Math.random;
    Math.random = () => 400 / 900; // o sorteio antigo dava cust-500
    try {
      for (const expr of idExprs) {
        const db = new Map<string, Cat>([['cust-500', { id: 'cust-500', name: 'Isabela antiga' }], ['cust-501', { id: 'cust-501', name: 'Outro' }]]);
        const st = createSyncState<Cat>();
        const loadedRows = [...db.values()];
        resetSyncState(st, USER_A, loadedRows, catKey);
        const created = [{ id: makeId(expr), name: 'Nova 1' }, { id: makeId(expr), name: 'Nova 2' }];
        const { client, calls } = makeFakeClient();
        await runTableSync(st, USER_A, [...loadedRows, ...created], catKey, (changed) => saveCustomers(client, USER_A)(changed));
        calls.forEach(c => c.rows!.forEach(r => db.set(r.id, { id: r.id, name: r.name })));
        assert.equal(db.get('cust-500')!.name, 'Isabela antiga', 'cliente antigo intacto');
        assert.equal(db.size, 4, 'dois antigos + dois novos');
        assert.deepEqual(calls.flatMap(c => c.rows!.map(r => r.id)), created.map(c => c.id), 'antigos não são regravados');
      }
    } finally {
      Math.random = realRandom;
    }
  });

  await test('id de cliente novo: 20 mil sem repetir, fora da faixa antiga, com e sem randomUUID', () => {
    const check = () => {
      const ids = Array.from({ length: 20000 }, () => makeId(idExprs[0]));
      assert.equal(new Set(ids).size, ids.length);
      assert.ok(ids.every(id => /^cust-[a-z0-9-]{12,}$/.test(id) && !/^cust-\d+$/.test(id)));
    };
    check();
    // http sem TLS não tem crypto.randomUUID
    const own = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try { check(); } finally {
      if (own) Object.defineProperty(crypto, 'randomUUID', own);
      else delete (crypto as any).randomUUID;
    }
    assert.match(makeId(idExprs[0]), /^cust-[0-9a-f]{8}-[0-9a-f-]{27}$/);
  });

  // ---------- asserção global e checagem do código ----------
  await test('nenhum delete em todos os testes sem eq(user_id) e in não vazio (<= 100)', () => {
    const dels = allCalls.filter(c => c.op === 'delete');
    assert.ok(dels.length > 0);
    for (const d of dels) {
      assert.ok(d.eq.some(([col, v]) => col === 'user_id' && typeof v === 'string' && v.length > 0), 'delete sem user_id');
      assert.ok(d.inFilter && d.inFilter[1].length >= 1 && d.inFilter[1].length <= DELETE_BATCH_SIZE, 'delete sem in');
      assert.notEqual(d.table, 'customers');
    }
  });

  await test('código: syncRows não existe e não há .not(..., "in", ...) em src/', () => {
    const files: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach(f => {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f)) files.push(p);
    });
    walk(join(import.meta.dirname, '..', 'src'));
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      assert.ok(!src.includes('syncRows'), `syncRows em ${f}`);
      assert.ok(!/\.not\([^)]*['"]in['"]/.test(src), `.not in em ${f}`);
    }
    const repo = readFileSync(join(import.meta.dirname, '..', 'src', 'lib', 'workspaceRepo.ts'), 'utf8');
    assert.match(repo, /syncCustomers = \([^;]*saveCustomersAdopting\(supabase, userId,/, 'syncCustomers sem exclusão');
    const helpers = readFileSync(join(import.meta.dirname, '..', 'src', 'lib', 'syncHelpers.ts'), 'utf8');
    assert.match(helpers, /syncChangedRows\(client, 'customers', userId, [^;]*'id', 'id', \[\]\)/, 'clientes sem exclusão');
    assert.match(repo, /from\('customers'\)\.select\('\*'\)\.eq\('user_id', userId\)\s*\.order\('created_at'[^)]*\)\.order\('id'[^)]*\)\s*\.range\(from, to\)/, 'paginação de clientes filtrada e ordenada');
  });

  console.log(`\n${passed} testes passaram.`);
}

main().catch(() => process.exit(1));
