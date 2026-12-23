import { Order } from '../types';

// The sequential number is assigned in the background shortly after
// checkout (see assignOrderNumber in AppContext), so it may briefly be
// missing on a just-placed order — falls back to the legacy random id
// (still relabelled LUV->PED) rather than showing a blank code.
export function formatOrderCode(order: Order): string {
  return order.orderNumber != null ? `PED-${String(order.orderNumber).padStart(4, '0')}` : order.id.replace('LUV', 'PED');
}

export function safeNumber(val: any, fallback = 0): number {
  if (val === null || val === undefined) return fallback;
  const num = typeof val === 'number' ? val : parseFloat(String(val));
  return isNaN(num) ? fallback : num;
}

// What a product actually costs: the LOWER of its two prices. The menu card
// always showed `price` as the big number and `promoPrice` struck through,
// while the cart charged `promoPrice` — so a product saved as
// "Preço Original R$78 / Promocional R$100" (how AI Studio combos are
// created) displayed R$78 but charged R$100. Charging/showing the lower one
// everywhere keeps display and charge in agreement under either convention.
export function getUnitPrice(p: { price: any; promoPrice?: any }): number {
  const price = safeNumber(p.price);
  const promo = safeNumber(p.promoPrice);
  return promo > 0 ? Math.min(price > 0 ? price : promo, promo) : price;
}

// The higher price, shown struck through next to getUnitPrice — null when
// there's no real discount to show.
export function getStrikePrice(p: { price: any; promoPrice?: any }): number | null {
  const price = safeNumber(p.price);
  const promo = safeNumber(p.promoPrice);
  if (promo <= 0 || price <= 0 || promo === price) return null;
  return Math.max(price, promo);
}

// Money math in whole cents: summing floats (0.1 + 0.2…) and unrounded
// percentage discounts made a total disagree with its own lines by a cent.
export function roundMoney(val: number): number {
  return Math.round((safeNumber(val) + Number.EPSILON) * 100) / 100;
}

// One cart/order line: unit price × quantity, plus the line's extras (each
// extra's quantity is chosen for the whole line, not per unit).
export function lineTotal(item: { product: { price: any; promoPrice?: any }; quantity: any; extras?: { price: any; quantity: any }[] }): number {
  const extras = (item.extras || []).reduce((s, ex) => s + safeNumber(ex.price) * safeNumber(ex.quantity), 0);
  return roundMoney(getUnitPrice(item.product) * safeNumber(item.quantity, 1) + extras);
}

// The single source of truth for checkout math — the cart screen and the
// saved order both use it, so what the customer sees is what is stored.
// The discount never exceeds what it can discount, so
// subtotal + fee − discount === total always holds to the cent.
export function computeCartTotals(
  items: Parameters<typeof lineTotal>[0][],
  deliveryFee: any,
  coupon?: { discountType: string; value: any } | null
): { subtotal: number; deliveryFee: number; discountAmount: number; total: number } {
  const subtotal = roundMoney(items.reduce((s, item) => s + lineTotal(item), 0));
  const fee = roundMoney(deliveryFee);
  let discount = 0;
  if (coupon) {
    if (coupon.discountType === 'percentage') discount = (subtotal * safeNumber(coupon.value)) / 100;
    else if (coupon.discountType === 'fixed') discount = safeNumber(coupon.value);
    else if (coupon.discountType === 'free_delivery') discount = fee;
  }
  const discountAmount = roundMoney(Math.min(Math.max(0, discount), subtotal + fee));
  const total = roundMoney(subtotal + fee - discountAmount);
  return { subtotal, deliveryFee: fee, discountAmount, total };
}

export function formatCurrency(val: any): string {
  return safeNumber(val).toFixed(2);
}

export function formatBRL(val: any): string {
  return `R$ ${formatCurrency(val)}`;
}

export function parseCashAmount(val: string): number {
  if (!val) return 0;
  const cleaned = val.replace(/[^0-9.,]/g, '');
  if (!cleaned) return 0;

  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      const norm = cleaned.replace(/\./g, '').replace(',', '.');
      return parseFloat(norm) || 0;
    } else {
      const norm = cleaned.replace(/,/g, '');
      return parseFloat(norm) || 0;
    }
  }

  if (cleaned.includes(',')) {
    const norm = cleaned.replace(',', '.');
    return parseFloat(norm) || 0;
  }

  return parseFloat(cleaned) || 0;
}

// customers.id is a GLOBAL primary key shared by every restaurant, so it must
// be unique platform-wide. The old `cust-<100..999>` (900 values) collided
// within a few dozen customers and the save then failed forever — same bug
// the order id had (see createOrder in AppContext).
export function newCustomerId(): string {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return `cust-${rand}`;
}
