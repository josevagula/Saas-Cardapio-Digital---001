// Tests for tarefa 008 — run with:
//   npx tsx scripts/test-promessas.ts
//
// No real server: the public menu uses the real supabase-js client with a fake
// fetch, so nothing leaves this machine.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { fetchPublicMenuRows, loadWithRetry } from '../src/lib/publicMenuLoad';
import { closeGate, createAccountGate, isCurrentLoad, openGate } from '../src/lib/accountGate';
import { ALL_TUTORIAL_MODULES, TUTORIAL_MODULES, withRealVideos } from '../src/data/tutorialVideos';
import { normalizeWhatsappPhone, whatsappMessageUrl } from '../src/utils/whatsappLink';
import { firstChargeInfo } from '../src/utils/firstCharge';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FALHOU - ${name}`);
    throw err;
  }
}

type Reply = 'offline' | 'erro500' | 'trava' | any[];
function fakeClient(reply: (table: string, call: number) => Reply) {
  const calls: Record<string, number> = {};
  const client = createClient('http://supabase.test', 'chave-falsa', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input: any, init?: any) => {
        const table = new URL(String(input)).pathname.split('/').pop()!;
        calls[table] = (calls[table] ?? 0) + 1;
        const r = reply(table, calls[table]);
        if (r === 'offline') throw new TypeError('fetch failed');
        if (r === 'trava') return new Promise<Response>((_, reject) =>
          init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
        if (r === 'erro500') return new Response('{"message":"erro interno"}', { status: 500 });
        return new Response(JSON.stringify(r), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    }
  });
  return { client, calls };
}
const okMenu = (table: string): any[] => table === 'visual_configs' ? [{ user_id: 'dono' }] : [{ id: table }];
const fast = { delaysMs: [1, 1] };
const load = (client: any, opts = {}) => loadWithRetry(s => fetchPublicMenuRows(client, 'loja', s), { ...fast, ...opts });

async function main() {
  await test('cardápio: link que não existe devolve null, sem tentar de novo', async () => {
    const { client, calls } = fakeClient(() => []);
    assert.equal(await load(client), null);
    assert.deepEqual(calls, { visual_configs: 1 });
  });
  for (const table of ['visual_configs', 'categories', 'products']) {
    for (const failure of ['offline', 'erro500'] as const) {
      await test(`cardápio: ${failure} em ${table} lança erro depois de 3 tentativas`, async () => {
        const { client, calls } = fakeClient(t => (t === table ? failure : okMenu(t)));
        await assert.rejects(load(client));
        assert.equal(calls[table], 3);
      });
    }
  }
  await test('cardápio: falha passageira se resolve sozinha', async () => {
    const { client } = fakeClient((t, n) => (t === 'products' && n < 3 ? 'offline' : okMenu(t)));
    const rows = await load(client);
    assert.deepEqual(rows?.products, [{ id: 'products' }]);
  });
  await test('cardápio: cupons falhando não derrubam o cardápio', async () => {
    const { client } = fakeClient(t => (t === 'coupons' ? 'erro500' : okMenu(t)));
    const rows = await load(client);
    assert.deepEqual(rows?.coupons, []);
    assert.equal(rows?.products.length, 1);
  });
  await test('cardápio: servidor que não responde termina em erro, nunca espera para sempre', async () => {
    const { client } = fakeClient(() => 'trava');
    const t0 = Date.now();
    await assert.rejects(load(client, { totalMs: 80 }), /Tempo esgotado/);
    assert.ok(Date.now() - t0 < 2000);
  });
  await test('cardápio: cancelar (sair da tela) para as tentativas', async () => {
    const { client, calls } = fakeClient(() => 'offline');
    const c = new AbortController();
    const p = load(client, { delaysMs: [50, 50], signal: c.signal });
    setTimeout(() => c.abort(), 20);
    await assert.rejects(p, /cancelado/);
    await new Promise(r => setTimeout(r, 120));
    assert.equal(calls.visual_configs, 1);
  });

  await test('demonstração: volta ao painel só salva depois de reler a mesma conta', () => {
    const gate = createAccountGate();
    const first = closeGate(gate);
    assert.ok(openGate(gate, 'conta-A', first));
    closeGate(gate); // entra na Demonstração
    assert.notEqual(gate.openFor, 'conta-A');
    assert.notEqual(gate.openFor, null);
    const reload = closeGate(gate); // volta ao painel: nova leitura
    assert.equal(gate.openFor, undefined);
    assert.ok(openGate(gate, 'conta-A', reload));
    assert.equal(gate.openFor, 'conta-A');
  });
  await test('demonstração: leitura que termina atrasada não reabre o salvamento', () => {
    const gate = createAccountGate();
    const slow = closeGate(gate);
    closeGate(gate); // Demonstração aberta com a leitura em andamento
    assert.equal(isCurrentLoad(gate, slow), false);
    assert.equal(openGate(gate, 'conta-A', slow), false);
    assert.equal(gate.openFor, undefined);
  });
  await test('demonstração: no código, a trava fecha antes de qualquer dado de exemplo', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'src', 'context', 'AppContext.tsx'), 'utf8');
    const body = src.slice(src.indexOf('const enterDemoMode = () => {'));
    const close = body.indexOf('closeGate(syncGateRef.current)');
    assert.ok(close > 0 && close < body.indexOf('INITIAL_'));
    assert.equal(src.split('syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug').length - 1, 7);
  });

  await test('aulas: só as 4 com vídeo real, sem módulo vazio', () => {
    assert.deepEqual(TUTORIAL_MODULES.flatMap(m => m.lessons.map(l => l.id)), ['pp-1', 'pp-2', 'pp-3', 'ca-1']);
    assert.deepEqual(TUTORIAL_MODULES.map(m => m.id), ['primeiros-passos', 'cardapio']);
    for (const l of TUTORIAL_MODULES.flatMap(m => m.lessons)) {
      readFileSync(join(import.meta.dirname, '..', 'public', l.videoUrl));
    }
  });
  await test('aulas: as de exemplo continuam guardadas e aparecem ao ganhar vídeo', () => {
    assert.equal(ALL_TUTORIAL_MODULES.flatMap(m => m.lessons).length, 12);
    const recorded = ALL_TUTORIAL_MODULES.map(m => ({ ...m, lessons: m.lessons.map(l => (l.id === 've-1' ? { ...l, videoUrl: '/tutoriais/x.mp4' } : l)) }));
    assert.equal(withRealVideos(recorded).at(-1)?.id, 'vendas');
  });

  await test('WhatsApp: telefones válidos ganham o 55 uma vez só', () => {
    for (const p of ['(43) 99678-7495', '43996787495', '5543996787495', '+55 (43) 99678-7495', '043996787495']) {
      assert.equal(normalizeWhatsappPhone(p), '5543996787495', p);
    }
    assert.equal(normalizeWhatsappPhone('(43) 3256-1234'), '554332561234');
    assert.equal(normalizeWhatsappPhone('(55) 99678-7495'), '5555996787495'); // DDD 55 (RS)
  });
  await test('WhatsApp: telefone inválido não gera link', () => {
    for (const p of ['', undefined, null, '996787495', '123', 'sem telefone', '4399678749512345', '00000000000']) {
      assert.equal(whatsappMessageUrl(p, 'oi'), null, String(p));
    }
  });
  await test('WhatsApp: mensagem chega inteira no link', () => {
    const msg = 'Olá, *Zé & Cia*!\n🛵 Total: R$ 10,00 #1';
    const url = new URL(whatsappMessageUrl('43996787495', msg)!);
    assert.equal(url.searchParams.get('phone'), '5543996787495');
    assert.equal(url.searchParams.get('text'), msg);
  });

  const end = '2027-01-10T23:59:59-03:00';
  const at = (iso: string) => new Date(iso);
  await test('primeira cobrança: aparece de 3 dias antes até o dia', () => {
    assert.equal(firstChargeInfo('trialing', end, null, at('2027-01-06T23:59:00-03:00')), null);
    assert.deepEqual(firstChargeInfo('trialing', end, null, at('2027-01-07T00:01:00-03:00')), { date: '10/01/2027', price: 'R$ 127', daysLeft: 3 });
    assert.equal(firstChargeInfo('trialing', end, null, at('2027-01-10T22:00:00-03:00'))?.daysLeft, 0);
    assert.equal(firstChargeInfo('trialing', end, null, at('2027-01-11T00:01:00-03:00')), null);
  });
  await test('primeira cobrança: data vinda do banco em UTC continua no dia certo do Brasil', () => {
    assert.equal(firstChargeInfo('trialing', '2027-01-11T02:59:59+00:00', null, at('2027-01-09T12:00:00-03:00'))?.date, '10/01/2027');
  });
  await test('primeira cobrança: preço próprio', () => {
    assert.equal(firstChargeInfo('trialing', end, 80, at('2027-01-09T12:00:00-03:00'))?.price, 'R$ 80');
    assert.equal(firstChargeInfo('trialing', end, 99.9, at('2027-01-09T12:00:00-03:00'))?.price, 'R$ 99,90');
  });
  await test('primeira cobrança: cortesia, ativa, cancelada ou sem data não mostram aviso', () => {
    for (const s of ['exempt', 'active', 'canceled', 'incomplete', 'past_due']) {
      assert.equal(firstChargeInfo(s, end, null, at('2027-01-09T12:00:00-03:00')), null, s);
    }
    assert.equal(firstChargeInfo('trialing', null, null), null);
  });

  console.log(`\n${passed} testes passaram.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
