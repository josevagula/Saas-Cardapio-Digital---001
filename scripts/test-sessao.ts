// Never lose a change in silence (tarefa 009): ended session, leaving, what
// stays in the browser and customers that already exist in the database.
// Run with:  npx tsx scripts/test-sessao.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { abandonPendingSaves, getSyncPendingCount, retryUntilSuccess, waitForPendingSaves } from '../src/lib/retry';
import { guardAccountRequests, setAccountExpected } from '../src/lib/accountRequests';
import { clearAccountStorage } from '../src/lib/accountStorage';
import { createSyncState, enqueueTableSync, resetSyncState, saveCustomersAdopting, adoptCustomer } from '../src/lib/syncHelpers';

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
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const read = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', 'src', ...p), 'utf8').replace(/\r\n/g, '\n');
const silent = async (fn: () => Promise<void>) => {
  const original = console.error;
  console.error = () => {};
  try { await fn(); } finally { console.error = original; }
};

// ---------- customers table with the real constraints ----------
type Cust = { id: string; name: string; phone: string; email: string; address: string; loyaltyPoints: number };
function fakeCustomers(rows: any[], hooks: { beforeUpsert?: () => void } = {}) {
  const ops: string[] = [];
  const client = {
    from: () => ({
      select: () => {
        const eq: [string, unknown][] = [];
        const b: any = {
          eq(c: string, v: unknown) { eq.push([c, v]); return b; },
          limit(n: number) {
            ops.push('select');
            assert.ok(eq.some(([c]) => c === 'user_id'), 'busca sem user_id');
            return Promise.resolve({ data: rows.filter(r => eq.every(([c, v]) => r[c] === v)).slice(0, n), error: null });
          }
        };
        return b;
      },
      delete: () => { throw new Error('cliente nunca é apagado'); },
      upsert(batch: any[]) {
        hooks.beforeUpsert?.();
        hooks.beforeUpsert = undefined;
        ops.push('upsert');
        for (const row of batch) {
          if (rows.some(r => r.id !== row.id && r.user_id === row.user_id && r.phone === row.phone)) {
            return Promise.resolve({ error: { message: 'duplicate key value violates unique constraint "customers_user_id_phone_key"' } });
          }
        }
        for (const row of batch) {
          const found = rows.find(r => r.id === row.id);
          if (found) Object.assign(found, row); else rows.push({ loyalty_points: 0, order_count: 0, ...row });
        }
        return Promise.resolve({ error: null });
      }
    })
  };
  return { client, rows, ops };
}
const toRow = (c: Cust) => ({ id: c.id, user_id: 'A', name: c.name, phone: c.phone, email: c.email || null, address: c.address || null });
const cust = (id: string, phone: string, x: Partial<Cust> = {}): Cust => ({ id, name: `Nome ${id}`, phone, email: '', address: '', loyaltyPoints: 0, ...x });

async function main() {
  await test('cliente que já existe no banco: adota a linha, sem duplicar nem mexer nos pontos', async () => {
    const db = fakeCustomers([
      { id: 'banco', user_id: 'A', name: 'Ana', phone: '1', email: 'ana@real.com', address: 'Rua 1', loyalty_points: 5, order_count: 1 },
      { id: 'outra-conta', user_id: 'B', name: 'X', phone: '1', email: null, address: null, loyalty_points: 99, order_count: 9 }
    ]);
    const state = createSyncState<Cust>();
    const old = cust('antigo', '2');
    db.rows.push({ ...toRow(old), loyalty_points: 3, order_count: 1 });
    resetSyncState(state, 'A', [old], c => c.id);
    let screen = [{ ...old, name: 'Editado' }, cust('novo', '1', { name: 'Ana', email: 'ana@exemplo.com', loyaltyPoints: 5 })];
    const save = () => enqueueTableSync(state, 'A', screen, c => c.id, changed =>
      saveCustomersAdopting(db.client, 'A', changed, c => state.synced.has(c.id), toRow, (localId, existing) => {
        screen = screen.map(c => (c.id === localId ? adoptCustomer(c, existing) : c));
      }));
    await save();
    await save();
    assert.deepEqual(screen.map(c => c.id), ['antigo', 'banco']);
    assert.equal(db.rows.length, 3);
    const ana = db.rows.find(r => r.id === 'banco');
    assert.deepEqual([ana.loyalty_points, ana.order_count, ana.email, ana.address], [5, 1, 'ana@real.com', 'Rua 1']);
    assert.equal(db.rows.find(r => r.id === 'antigo').name, 'Editado', 'edição de outro cliente vai junto');
    assert.equal(db.rows.find(r => r.id === 'outra-conta').loyalty_points, 99);
    const before = db.ops.length;
    await save();
    assert.equal(db.ops.length, before, 'nada muda, nada é enviado');
  });

  await test('adoção: o cadastro do banco vence, só o campo vazio é preenchido; edição do dono em cliente carregado vale', async () => {
    const db = fakeCustomers([
      { id: 'cheio', user_id: 'A', name: 'Nome Real', phone: '1', email: 'real@x.com', address: 'Endereço Real', loyalty_points: 5, order_count: 1 },
      { id: 'vazio', user_id: 'A', name: 'Bia', phone: '2', email: null, address: null, loyalty_points: 0, order_count: 0 }
    ]);
    const state = createSyncState<Cust>();
    resetSyncState(state, 'A', [], c => c.id);
    const fromOrder = { name: 'Nome do Pedido', email: 'pedido@x.com', address: 'Endereço do Pedido' };
    let screen = [cust('n1', '1', fromOrder), cust('n2', '2', fromOrder)];
    const save = () => enqueueTableSync(state, 'A', screen, c => c.id, changed =>
      saveCustomersAdopting(db.client, 'A', changed, c => state.synced.has(c.id), toRow, (localId, existing) => {
        screen = screen.map(c => (c.id === localId ? adoptCustomer(c, existing) : c));
      }));
    const fields = (c: any) => [c.id, c.name, c.email, c.address];
    const expected = [['cheio', 'Nome Real', 'real@x.com', 'Endereço Real'], ['vazio', 'Bia', 'pedido@x.com', 'Endereço do Pedido']];
    await save();
    await save();
    assert.deepEqual(screen.map(fields), expected, 'tela');
    assert.deepEqual(db.rows.map(fields), expected, 'banco');
    screen = screen.map(c => (c.id === 'cheio' ? { ...c, name: 'Corrigido', address: 'Rua Nova' } : c));
    await save();
    assert.deepEqual(fields(db.rows[0]), ['cheio', 'Corrigido', 'real@x.com', 'Rua Nova'], 'edição do dono');
  });

  await test('linha criada entre a busca e a gravação: a nova tentativa adota', async () => {
    const db = fakeCustomers([], { beforeUpsert: () => db.rows.push({ id: 'banco', user_id: 'A', name: 'Ana', phone: '1', email: null, address: null, loyalty_points: 5, order_count: 1 }) });
    const adopted: string[] = [];
    const save = () => saveCustomersAdopting(db.client, 'A', [cust('novo', '1')], () => false, toRow, (_l, e) => { adopted.push(e.id); });
    await assert.rejects(save, /customers_user_id_phone_key/);
    assert.deepEqual(adopted, []);
    await save();
    assert.deepEqual(adopted, ['banco']);
    assert.equal(db.rows.length, 1);
    assert.equal(db.rows[0].loyalty_points, 5);
  });

  await test('cliente realmente novo é inserido uma vez; cliente conhecido não gera busca', async () => {
    const db = fakeCustomers([]);
    await saveCustomersAdopting(db.client, 'A', [cust('novo', '1')], () => false, toRow, () => assert.fail('não havia o que adotar'));
    assert.deepEqual(db.rows.map(r => r.id), ['novo']);
    await saveCustomersAdopting(db.client, 'A', [cust('novo', '1', { name: 'B' })], () => true, toRow, () => {});
    assert.deepEqual(db.ops, ['select', 'upsert', 'upsert']);
  });

  await test('sem renovar o login, nada vai ao banco como visitante', async () => {
    const sent: string[] = [];
    const guarded = guardAccountRequests('publica', (async (url: string) => { sent.push(url); return new Response('[]'); }) as typeof fetch);
    const call = (url: string, token: string, method = 'DELETE') => guarded(url, { method, headers: new Headers({ Authorization: `Bearer ${token}` }) });
    setAccountExpected(true);
    await assert.rejects(call('https://x/rest/v1/coupons?code=eq.A', 'publica'), /Login ainda não renovado/);
    await assert.rejects(call('https://x/rest/v1/orders', 'publica', 'GET'));
    await call('https://x/rest/v1/coupons', 'da-conta');
    await call('https://x/auth/v1/token', 'publica', 'POST');
    setAccountExpected(false);
    await call('https://x/rest/v1/orders', 'publica', 'POST'); // visitante fazendo pedido
    assert.equal(sent.length, 3);
  });

  await test('espera das gravações: termina quando salva e desiste no prazo', async () => {
    assert.equal(await waitForPendingSaves(10), true);
    let done!: () => void;
    retryUntilSuccess(() => new Promise<void>(r => { done = r; }));
    assert.equal(await waitForPendingSaves(30), false);
    setTimeout(() => done(), 20);
    assert.equal(await waitForPendingSaves(1000), true);
  });

  await test('sessão encerrada: gravações param de tentar; leitura não conta como alteração', () => silent(async () => {
    let tries = 0;
    retryUntilSuccess(async () => { tries++; throw new Error('sem rede'); });
    const stopLoad = retryUntilSuccess(async () => { throw new Error('sem rede'); }, { isSave: false });
    await wait(10);
    assert.equal(getSyncPendingCount(), 1);
    abandonPendingSaves();
    assert.equal(getSyncPendingCount(), 0);
    stopLoad();
    await wait(2300);
    assert.equal(tries, 1);
    assert.equal(getSyncPendingCount(), 0);
  }));

  await test('limpeza do navegador: só sushi_*, preferências ficam', () => {
    const data = new Map<string, string>();
    (globalThis as any).localStorage = {
      get length() { return data.size; },
      key: (i: number) => [...data.keys()][i] ?? null,
      removeItem: (k: string) => { data.delete(k); }
    };
    const keep = ['sb-abc-auth-token', 'zushy_terms_acceptance_pending', 'cookieyes-consent', 'zushy_printer_device_map', 'zushy-tutorial-progress'];
    for (const k of ['sushi_customers', keep[0], 'sushi_orders', 'sushi_products_1111-2222', keep[1], 'sushi_account_credentials', ...keep.slice(2), 'sushi_plan_status']) data.set(k, '1');
    clearAccountStorage();
    assert.deepEqual([...data.keys()].sort(), [...keep].sort());
    delete (globalThis as any).localStorage;
    clearAccountStorage(); // sem storage: não quebra
  });

  await test('código: nada da conta vai para o localStorage, Sair é local e pontos só mudam pelas RPCs', () => {
    const app = read('context', 'AppContext.tsx');
    assert.ok(!/localStorage\.(get|set)Item/.test(app));
    const supa = read('lib', 'supabase.ts');
    assert.match(supa, /signOut\(\{ scope: 'local' \}\)/);
    assert.ok(!/signOut\(\)/.test(supa + read('context', 'AuthContext.tsx')));
    const row = read('lib', 'workspaceRepo.ts').match(/const customerToRow[\s\S]*?\}\);/)![0];
    assert.ok(!/^\s*(loyalty_points|order_count|last_order_date):/m.test(row));
  });

  console.log(`\n${passed} testes passaram.`);
}

main().catch(err => { console.error(err); process.exit(1); });
