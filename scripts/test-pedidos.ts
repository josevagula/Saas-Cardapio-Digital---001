// Malformed orders sent by visitors must never take a screen down (tarefa 008,
// item 9) — run with:  npx tsx scripts/test-pedidos.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeKit, normalizeOrderItems, NAMELESS_ITEM } from '../src/lib/orderItems';
import { applyOrderFilters, defaultOrderFilters, productOptionsFromOrders, productSalesInOrders } from '../src/utils/orderFilters';
import { computeLoyaltyByPhone } from '../src/utils/loyalty';
import { aggregateCustomers, computeRecompraForRange, computeVipRanking } from '../src/utils/analyticsStats';
import { own, safeMap } from '../src/utils/safeMap';
import { computePaymentDistribution, computeRealSalesSummary, computeRealUnitsSoldByProductId } from '../src/utils/salesStats';
import { computeCartTotals } from '../src/utils/formatters';
import { buildOrderReceipt } from '../src/lib/printing/receiptTemplates';
import type { Order, PrintingConfig } from '../src/types';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FALHOU - ${name}`);
    throw err;
  }
}

const full = () => ({
  product: {
    id: 'p1', name: 'Combo', description: 'd', price: 50, promoPrice: 45, cartOfferPrice: 40, categoryIds: ['c1'], imageUrl: 'https://x/y.jpg',
    isAvailable: true, ingredients: ['salmão', 'cream cheese'], salesCount: 3, tags: ['novo'], salesSuccessRate: 'high', totalPieces: 20,
    supportsHalfAndHalf: true, halfAndHalfFlavors: ['a', 'b'], extras: [{ id: 'e1', name: 'Tarê', price: 2, maxQuantity: 5 }],
    categoryDisplayOrder: { c1: 2 }, campoFuturo: { x: 1 }
  },
  quantity: 2, notes: 'sem gelo', removedIngredients: ['cream cheese'], comboFlavors: [{ flavorName: 'Skin', pieces: 10 }],
  halfAndHalf: { flavor1: 'a', flavor2: 'b' }, extras: [{ id: 'e1', name: 'Tarê', price: 2, quantity: 1 }], hashiCount: 2, isCartOffer: true, outroCampo: [1]
});

const bad: Record<string, unknown> = {
  'product.name objeto': [{ product: { id: 'x', name: { a: 1 }, price: 10 }, quantity: 1 }],
  'extras texto': [{ product: { id: 'x', name: 'Temaki', price: 10 }, quantity: 1, extras: 'abc' }],
  'removedIngredients texto': [{ product: { id: 'x', name: 'Temaki', price: 10 }, quantity: 1, removedIngredients: 'x' }],
  'removedIngredients com objetos': [{ product: { id: 'x', name: 'Temaki', price: 10 }, quantity: 1, removedIngredients: [{}, null, 'alga'] }],
  'comboFlavors e halfAndHalf errados': [{ product: { id: 'x', name: 'Temaki', price: 10 }, quantity: 1, comboFlavors: { a: 1 }, halfAndHalf: { flavor1: {} } }],
  'extras com nulos e objetos': [{ product: { id: 'x', name: 'Temaki', price: 10 }, quantity: 1, extras: [null, 1, { id: {}, name: [], price: 'x', quantity: {} }] }],
  'itens nulos': [null, undefined, 'a', 3, []],
  'sem produto': [{ quantity: 1 }, { product: null, quantity: 1 }, { product: 'x' }, { product: [] }],
  'quantity texto': [{ product: { id: 'x', name: 'Temaki', price: 10 }, quantity: '2' }, { product: { id: 'x', name: 'Temaki', price: 10 }, quantity: 'abc' }],
  'textos objeto': [{ product: { id: {}, name: 'T', price: { v: 1 }, imageUrl: {}, ingredients: 'x', extras: 'x', categoryIds: 5 }, quantity: 1, notes: { a: 1 } }],
  'items objeto': { a: 1 },
  'items texto': 'abc',
  'items nulo': null
};
const asOrder = (id: string, items: unknown): Order => ({
  id, customerName: 'Fulano', customerPhone: '43999998888', status: 'preparing', paymentMethod: 'pix', deliveryMethod: 'pickup',
  deliveryFee: 0, discountAmount: 0, total: 10, pointsEarned: 0, createdAt: new Date().toISOString(), items: normalizeOrderItems(items)
});

test('pedido válido completo sai o mesmo objeto, sem perder nada', () => {
  const items = [full()];
  const before = JSON.stringify(items);
  assert.equal(normalizeOrderItems(items), items);
  assert.equal(JSON.stringify(items), before);
});
test('pedidos antigos válidos (campos ausentes ou nulos) não mudam', () => {
  const items = [{ product: { id: 'p', name: 'N', price: 0, promoPrice: null }, quantity: 1, notes: '', extras: null, removedIngredients: [], halfAndHalf: null }];
  assert.equal(normalizeOrderItems(items), items);
});
test('pedido válido com um item ruim: o item bom continua o mesmo objeto', () => {
  const good = full();
  const out = normalizeOrderItems([good, null]);
  assert.equal(out.length, 1);
  assert.equal(out[0], good as any);
});
test('valores corrigidos', () => {
  const [a] = normalizeOrderItems(bad['product.name objeto']);
  assert.equal(a.product.name, NAMELESS_ITEM);
  assert.deepEqual(normalizeOrderItems(bad['extras texto'])[0].extras, []);
  assert.deepEqual(normalizeOrderItems(bad['removedIngredients texto'])[0].removedIngredients, []);
  assert.deepEqual(normalizeOrderItems(bad['removedIngredients com objetos'])[0].removedIngredients, ['alga']);
  assert.equal(normalizeOrderItems(bad['comboFlavors e halfAndHalf errados'])[0].halfAndHalf, undefined);
  assert.deepEqual(normalizeOrderItems(bad['extras com nulos e objetos'])[0].extras, [{ id: '', name: 'Adicional', price: 0, quantity: 1 }]);
  assert.deepEqual(normalizeOrderItems(bad['itens nulos']), []);
  assert.deepEqual(normalizeOrderItems(bad['sem produto']).map(i => [i.product.name, i.quantity]), Array(4).fill([NAMELESS_ITEM, 1]));
  assert.deepEqual(normalizeOrderItems(bad['quantity texto']).map(i => i.quantity), [2, 1]);
  for (const k of ['items objeto', 'items texto', 'items nulo']) assert.deepEqual(normalizeOrderItems(bad[k]), []);
});
test('normalizar de novo não muda mais nada', () => {
  for (const [k, v] of Object.entries(bad)) {
    const once = normalizeOrderItems(v);
    assert.equal(normalizeOrderItems(once), once, k);
  }
});
test('kit: válido não muda; texto dentro do kit vira número; lixo some', () => {
  const kit = { shoyuSachets: 2, wasabiPortions: 1, gengibrePortions: 1, guardanapos: 4 };
  assert.equal(normalizeKit(kit), kit);
  assert.deepEqual(normalizeKit({ shoyuSachets: {} }), { shoyuSachets: 0 });
  assert.equal(normalizeKit('x'), undefined);
  assert.equal(normalizeKit(null), undefined);
});
test('filtros, Dashboard, edição e recibo funcionam com todos os pedidos ruins', () => {
  const orders = [...Object.entries(bad).map(([k, v]) => asOrder(k, v)), asOrder('bom', [full()])];
  assert.equal(applyOrderFilters(orders, defaultOrderFilters()).length, orders.length);
  assert.ok(productOptionsFromOrders(orders).every(p => typeof p.name === 'string'));
  assert.ok(Number.isFinite(productSalesInOrders(orders, 'x').revenue));
  assert.ok(Object.values(computeRealUnitsSoldByProductId(orders)).every(Number.isFinite));
  assert.ok(Number.isFinite(computeRealSalesSummary(orders).monthlyRevenue));
  for (const o of orders) {
    assert.ok(Number.isFinite(computeCartTotals(o.items, 0, null).total));
    buildOrderReceipt(o, o.id, { printObservacoes: true } as PrintingConfig, 'ascii', 32);
  }
});
test('telefone, nome, produto, pagamento e id "__proto__", "constructor", "toString" são só texto', () => {
  const keys = ['__proto__', 'constructor', 'toString', 'hasOwnProperty'];
  const orders = keys.flatMap(k => [1, 2].map(n => ({
    ...asOrder(k, [{ product: { id: k, name: k, price: 10 }, quantity: 1 }]),
    status: 'delivered', customerPhone: k, customerName: k, paymentMethod: k, deliveryMethod: k, pointsEarned: n, couponCode: k
  }) as unknown as Order));
  const clean = () => assert.equal(Object.keys(Object.prototype).length, 0, 'Object.prototype sujo');
  const loyalty = computeLoyaltyByPhone(orders, {});
  clean();
  assert.deepEqual(Object.keys(loyalty).sort(), [...keys].sort());
  for (const k of keys) assert.deepEqual([loyalty[k].points, loyalty[k].orderCount], [3, 2]);
  const redeemed = safeMap<number>();
  for (const k of keys) redeemed[k] = (redeemed[k] ?? 0) + 1;
  const after = computeLoyaltyByPhone(orders, redeemed);
  for (const k of keys) assert.equal(after[k].points, 2);
  assert.equal(computeLoyaltyByPhone([], {}).toString, undefined);
  const units = computeRealUnitsSoldByProductId(orders);
  for (const k of keys) assert.equal(units[k], 2);
  const split = computePaymentDistribution(orders);
  assert.deepEqual(split.map(s => [s.name, s.value, s.amount]).sort(), keys.map(k => [k, 25, 20]).sort());
  const range = { start: new Date(Date.now() - 864e5), end: new Date() };
  assert.equal(aggregateCustomers(orders).length, keys.length);
  assert.ok(Number.isFinite(computeRecompraForRange(orders, range).value));
  assert.ok(computeVipRanking(orders, range, {}).every(r => Number.isFinite(r.score)));
  for (const o of orders) buildOrderReceipt(o, o.id, {} as PrintingConfig, 'ascii', 32);
  assert.equal(own({ pix: 'Pix' } as Record<string, string>, 'constructor'), undefined);
  clean();
});
test('pagamentos normais: cartões somados num só, valores em reais', () => {
  const o = (paymentMethod: string, total: number) => ({ ...asOrder('a', []), paymentMethod, total }) as Order;
  assert.deepEqual(computePaymentDistribution([o('pix', 50), o('credit_card', 30), o('debit_card', 20)]),
    [{ name: 'Pix', value: 50, amount: 50 }, { name: 'Cartão', value: 50, amount: 50 }]);
  assert.deepEqual(computePaymentDistribution([]), []);
});
test('código: rowToOrder normaliza e cada cartão tem a sua proteção', () => {
  const read = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', 'src', ...p), 'utf8');
  assert.match(read('lib', 'workspaceRepo.ts'), /items: normalizeOrderItems\(r\.items\)/);
  const screen = read('components', 'OrdersManager.tsx');
  assert.equal(screen.split('<OrderCardBoundary').length - 1, 2);
  assert.ok(!screen.includes('.map(renderOrderCard)'));
});

console.log(`\n${passed} testes passaram.`);
