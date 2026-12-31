// Orders placed while the panel was offline (tarefa 010): they show up and
// print once, without touching what the owner has changed.
// Run with:  npx tsx scripts/test-queda.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUTO_PRINT_MAX_AGE_MS, AUTO_PRINT_MAX_BATCH, LOOKBACK_MS, MAX_ORDER_ATTEMPTS, createOrderCatchup, shouldPrintLate, withOrderNumber } from '../src/lib/orderCatchup';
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
    gate: null as null | Promise<void>,
    // How the server treats a list that has a bad id, and which orders never load.
    listMode: 'ok' as 'ok' | 'recusa' | 'corta', bad: new Set<string>(), ones: [] as string[],
    held: [] as string[], status: { retrying: false, unread: 0 }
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
      const firstBad = ids.findIndex(id => s.bad.has(id));
      if (firstBad >= 0 && s.listMode === 'recusa') throw new Error('400');
      const answered = firstBad >= 0 && s.listMode === 'corta' ? ids.slice(0, firstBad) : ids;
      return s.database.filter(o => answered.includes(o.id));
    },
    fetchOne: async id => {
      s.ones.push(id);
      if (s.offline) throw new Error('sem internet');
      await s.gate;
      if (s.bad.has(id)) throw new Error('500');
      return s.database.find(o => o.id === id) ?? null;
    },
    onHeld: o => { s.held.push(o.id); },
    onStatus: st => { s.status = st; },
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

  const quiet = async (fn: () => Promise<void>) => {
    const original = console.error;
    console.error = () => {};
    try { await fn(); } finally { console.error = original; }
  };
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  for (const count of [1, 12]) {
    for (const mode of ['recusa', 'corta'] as const) {
      await test(`${count} pedido(s) ruim(ns) entre bons, servidor que ${mode} a lista: os bons entram e imprimem já`, () => quiet(async () => {
        const good = Array.from({ length: 7 }, (_, i) => order(`BOM-${i}`, 40 - i * 5));
        const bad = Array.from({ length: count }, (_, i) => order(`RUIM-${i}`, 39 - i * 2));
        const { s, catchup, ids } = setup([...good, ...bad]);
        s.listMode = mode;
        s.bad = new Set(bad.map(o => o.id));
        catchup.check();
        await settle();
        const names = good.map(o => o.id);
        assert.deepEqual([...ids()].sort(), names, 'todos os bons, na primeira passada');
        assert.deepEqual([...s.printed].sort(), names);
        assert.equal(s.status.retrying, true, 'ainda tentando: a tela não diz que está tudo certo');
        await wait(6300);
        assert.deepEqual(s.status, { retrying: false, unread: count });
        const tries = s.ones.filter(id => id === 'RUIM-0').length;
        assert.equal(tries, MAX_ORDER_ATTEMPTS);
        await wait(9000);
        assert.equal(s.ones.filter(id => id === 'RUIM-0').length, tries, 'não repete para sempre');
        // Later drop: the bad ones don't get in the way, and one that heals comes in.
        s.database.push(order('NOVO'));
        s.bad.delete('RUIM-0');
        catchup.check();
        await settle();
        assert.ok(ids().includes('NOVO') && ids().includes('RUIM-0'));
        assert.deepEqual(s.status, { retrying: false, unread: count - 1 });
        assert.equal(new Set(s.printed).size, s.printed.length, 'nada impresso duas vezes');
      }));
    }
  }

  await test('id fora do padrão nunca vai na lista, só sozinho', async () => {
    const odd = ['a")b,', 'x'.repeat(2500), 'com espaço', ''];
    const { s, catchup, ids } = setup([order('BOM'), ...odd.map(id => order(id)), order('x'.repeat(64))]);
    catchup.check();
    await settle();
    assert.deepEqual(s.fetched.flat().sort(), ['BOM', 'x'.repeat(64)].sort());
    assert.deepEqual([...s.ones].sort(), [...odd].sort());
    assert.equal(ids().length, 6);
  });

  await test('cada lote entra assim que chega; queda no meio repete só o que faltou', () => quiet(async () => {
    const { s, catchup, ids } = setup(Array.from({ length: 45 }, (_, i) => order(`P${String(i).padStart(2, '0')}`, 50 - i)));
    const push = s.fetched.push.bind(s.fetched);
    s.fetched.push = (...x) => { const n = push(...x); if (n === 2) s.offline = true; return n; };
    catchup.check();
    await settle();
    assert.equal(ids().length, 20, 'o primeiro lote já está na tela');
    assert.equal(s.status.unread, 0);
    s.offline = false;
    await wait(2100);
    assert.equal(ids().length, 45);
    assert.deepEqual(s.fetched.map(f => f.length), [20, 20, 20, 5]);
    assert.equal(s.printed.length, 0, 'mais de 20: nada imprime sozinho, nem o que sobrou para depois');
    assert.equal(s.held.length, 45);
  }));

  await test('falha de rede não conta contra o pedido e continua sendo repetida', () => quiet(async () => {
    const { s, catchup, ids } = setup([order('A')]);
    s.offline = true;
    for (let i = 0; i < MAX_ORDER_ATTEMPTS + 2; i++) { catchup.check(); catchup.arrived('A'); await settle(); }
    assert.deepEqual(s.status, { retrying: true, unread: 0 });
    s.offline = false;
    await wait(2100);
    assert.deepEqual(ids(), ['A']);
    assert.deepEqual(s.status, { retrying: false, unread: 0 });
  }));

  await test('até 20 imprime; acima disso avisa quantos', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => order(`P${i}`));
    const limit = setup(many(AUTO_PRINT_MAX_BATCH));
    limit.catchup.check();
    await settle();
    assert.deepEqual([limit.s.printed.length, limit.s.held.length], [20, 0]);
    const over = setup(many(AUTO_PRINT_MAX_BATCH + 1));
    over.catchup.check();
    await settle();
    assert.deepEqual([over.s.printed.length, over.s.held.length, over.ids().length], [0, 21, 21]);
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
