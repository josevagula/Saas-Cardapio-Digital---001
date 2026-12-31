// Orders placed while the panel was offline (tarefa 010): they show up and
// print once, without touching what the owner has changed.
// Run with:  npx tsx scripts/test-queda.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUTO_PRINT_MAX_AGE_MS, LOOKBACK_MS, createOrderCatchup, shouldPrintLate, withOrderNumber } from '../src/lib/orderCatchup';
import { claimOnce } from '../src/lib/printing/claimOnce';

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
const settle = () => new Promise(r => setTimeout(r, 20));
const NOW = Date.parse('2026-12-31T20:00:00Z');
const MIN = 60_000;
const order = (id: string, minutesAgo = 1, x: any = {}): any => ({ id, status: 'preparing', createdAt: new Date(NOW - minutesAgo * MIN).toISOString(), ...x });

function setup(database: any[], loaded: any[] = []) {
  const s = {
    database, ready: true, offline: false, now: NOW,
    screen: [...loaded] as any[], printed: [] as string[], sinces: [] as string[], fetched: [] as string[][],
    gate: null as null | Promise<void>
  };
  const known = new Set(loaded.map(o => o.id));
  const catchup = createOrderCatchup({
    isReady: () => s.ready,
    isKnown: id => known.has(id),
    fetchIdsSince: async since => {
      s.sinces.push(since);
      if (s.offline) throw new Error('sem internet');
      await s.gate;
      return s.database.filter(o => o.createdAt >= since).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(o => o.id);
    },
    fetchByIds: async ids => {
      s.fetched.push(ids);
      if (s.offline) throw new Error('sem internet');
      await s.gate;
      return s.database.filter(o => ids.includes(o.id));
    },
    add: o => { known.add(o.id); s.screen = [o, ...s.screen]; },
    print: o => { s.printed.push(o.id); },
    now: () => s.now
  });
  return { s, catchup, ids: () => s.screen.map(o => o.id) };
}

async function main() {
  await test('reconectou: entram só os que faltam, uma vez, com impressão, na ordem', async () => {
    const mine = order('A', 30, { status: 'dispatched' });
    const { s, catchup, ids } = setup([order('A', 30), order('B', 9), order('C', 5)], [mine]);
    catchup.check();
    await settle();
    assert.deepEqual(ids(), ['C', 'B', 'A']);
    assert.deepEqual(s.printed, ['B', 'C']);
    assert.deepEqual(s.fetched, [['B', 'C']], 'só os que faltam são baixados');
    assert.equal(s.screen[2], mine, 'a alteração local ainda não salva fica como está');
    catchup.check();
    await settle();
    assert.equal(s.fetched.length, 1);
    assert.deepEqual(s.printed, ['B', 'C']);
  });

  await test('a leitura olha só um período curto antes da última conferência', async () => {
    const { s, catchup, ids } = setup([order('historico', 60 * 24 * 30)]);
    catchup.check();
    await settle();
    s.now += 5 * MIN;
    catchup.check();
    await settle();
    s.now += 5 * MIN;
    catchup.check();
    await settle();
    assert.deepEqual(s.sinces.map(Date.parse), [NOW, NOW, NOW + 5 * MIN].map(t => t - LOOKBACK_MS));
    assert.deepEqual(ids(), []);
  });

  await test('pedido antigo aparece e não imprime; já enviado ou cancelado também não', async () => {
    const limit = AUTO_PRINT_MAX_AGE_MS / MIN;
    const { s, catchup, ids } = setup([order('velho', limit + 1), order('no-limite', limit), order('enviado', 3, { status: 'dispatched' }), order('cancelado', 2, { status: 'cancelled' })]);
    catchup.check();
    await settle();
    assert.deepEqual(ids().sort(), ['cancelado', 'enviado', 'no-limite', 'velho']);
    assert.deepEqual(s.printed, ['no-limite']);
    assert.equal(shouldPrintLate(order('adiantado', -600), NOW), true, 'celular adiantado');
    assert.equal(shouldPrintLate(order('x', 0, { createdAt: 'lixo' }), NOW), true, 'data ilegível');
  });

  await test('pedido ao vivo e conferência ao mesmo tempo: entra e imprime uma vez', async () => {
    const { s, catchup, ids } = setup([order('A')]);
    catchup.check();
    catchup.arrived('A');
    await settle();
    assert.deepEqual(ids(), ['A']);
    assert.deepEqual(s.printed, ['A']);
  });

  await test('ao vivo imprime mesmo com o relógio do celular errado', async () => {
    const { s, catchup } = setup([order('A', 60 * 24 * 365)]);
    catchup.arrived('A');
    await settle();
    assert.deepEqual(s.printed, ['A']);
  });

  await test('ao vivo com a internet caindo no meio: a volta da internet busca na hora', async () => {
    const { s, catchup, ids } = setup([order('A', 60 * 24 * 365)]);
    const original = console.error;
    console.error = () => {};
    s.offline = true;
    catchup.arrived('A');
    await settle();
    console.error = original;
    assert.deepEqual(ids(), []);
    s.offline = false;
    catchup.check();
    await settle();
    assert.deepEqual(ids(), ['A']);
    assert.deepEqual(s.printed, ['A']);
  });

  await test('anunciado enquanto a conta carregava: imprime mesmo já vindo na carga', async () => {
    const { s, catchup, ids } = setup([order('A')], [order('A')]);
    s.ready = false;
    catchup.arrived('A');
    catchup.check();
    await settle();
    assert.equal(s.fetched.length + s.sinces.length, 0, 'nada antes da carga');
    s.ready = true;
    catchup.check();
    await settle();
    assert.deepEqual(ids(), ['A']);
    assert.deepEqual(s.printed, ['A']);
  });

  await test('trocou de conta no meio da busca: nada entra nem imprime', async () => {
    for (const leave of ['stop', 'gate'] as const) {
      const { s, catchup, ids } = setup([order('A'), order('B')]);
      let release = () => {};
      s.gate = new Promise(r => { release = r; });
      catchup.check();
      catchup.arrived('B');
      if (leave === 'stop') catchup.stop(); else s.ready = false;
      release();
      await settle();
      catchup.arrived('A');
      if (leave === 'stop') catchup.check();
      await settle();
      assert.deepEqual([ids(), s.printed], [[], []], leave);
    }
  });

  await test('voltar para a aba só confere depois de um tempo', async () => {
    const { s, catchup } = setup([]);
    catchup.check();
    await settle();
    catchup.checkIfOlderThan(30_000);
    await settle();
    assert.equal(s.sinces.length, 1);
    s.now += 30_000;
    catchup.checkIfOlderThan(30_000);
    await settle();
    assert.equal(s.sinces.length, 2);
  });

  await test('o número do pedido não desfaz a mudança de etapa ainda não salva', () => {
    const saved = order('A');
    const numbered = { ...saved, orderNumber: 7 };
    assert.equal(withOrderNumber([saved], 'A', 7, saved, numbered)[0], numbered, 'sem alteração local: nada a reenviar');
    const edited = { ...saved, status: 'dispatched' };
    assert.deepEqual(withOrderNumber([edited], 'A', 7, saved, numbered)[0], { ...edited, orderNumber: 7 });
    assert.equal(withOrderNumber([numbered], 'A', 9)[0], numbered);
  });

  await test('duas abas ao mesmo tempo: só uma imprime', async () => {
    const held = new Set<string>();
    const locks: any = {
      request: async (name: string, _o: unknown, cb: (l: unknown) => Promise<void>) => {
        await null;
        if (held.has(name)) return cb(null);
        held.add(name);
        try { await cb({ name }); } finally { held.delete(name); }
      }
    };
    // Each tab only sees the other's mark a moment later.
    let mark = false;
    const tab = () => claimOnce('p', () => mark, () => { setTimeout(() => { mark = true; }, 5); }, locks, 30);
    assert.deepEqual((await Promise.all([tab(), tab(), tab()])).filter(Boolean).length, 1);
    await new Promise(r => setTimeout(r, 50));
    assert.equal(await tab(), false, 'depois de solto o bloqueio, a marca vale');
    let done = false;
    const old = () => claimOnce('q', () => done, () => { done = true; }, undefined);
    assert.deepEqual([await old(), await old()], [true, false], 'navegador sem bloqueio');
  });

  await test('o painel confere ao reconectar, na volta da internet, na aba e no fim da carga', () => {
    const app = readFileSync(join(import.meta.dirname, '..', 'src', 'context', 'AppContext.tsx'), 'utf8').replace(/\r\n/g, '\n');
    assert.match(app, /subscribe\(status => \{ if \(status === 'SUBSCRIBED'\) catchup\.check\(\); \}\)/);
    assert.match(app, /addEventListener\('online', onOnline\)/);
    assert.match(app, /addEventListener\('visibilitychange', onVisible\)/);
    assert.match(app, /if \(workspaceReady\) orderCatchupRef\.current\?\.check\(\);/);
    assert.doesNotMatch(app, /event: 'UPDATE'/, 'ouvir UPDATE volta o laço de gravação');
  });

  console.log(`\n${passed} testes passaram.`);
  process.exit(0);
}
main().catch(err => { console.error(err); process.exit(1); });
