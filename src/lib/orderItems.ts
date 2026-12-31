import type { KitAutoIncluded, OrderItem } from '../types';

// Orders are written by anonymous visitors (public menu), and `items` /
// `kit_auto_included` are free-form JSON: a malformed one used to crash every
// screen that draws orders, again on every reload. Everything read from the
// database goes through here first (see rowToOrder).
//
// A valid order comes back as the very same object, with every field,
// including ones this code doesn't know about. Absent/null optional fields are
// valid (older orders) and stay as they are.
//
// Kept free of './supabase' so scripts/test-pedidos.ts can exercise it.

const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const NAMELESS_ITEM = 'Item sem nome';

type Fix = (v: any) => any;

// Text: numbers are kept as text, anything else becomes the fallback.
const text = (fallback = ''): Fix => v =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : fallback;
const nameText = (fallback: string): Fix => v => text('')(v) || fallback;
// Finite number (numeric text is converted).
const number = (fallback: number | undefined = 0): Fix => v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  const n = typeof v === 'string' && v.trim() ? Number(v.trim().replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
// Units ordered: the kitchen must see at least one.
const quantity: Fix = v => {
  const n = number(1)(v);
  return n > 0 ? n : 1;
};
const bool: Fix = v => (typeof v === 'boolean' ? v : undefined);

// List with only the valid elements; the same list when nothing changed.
const list = (element: Fix): Fix => v => {
  if (!Array.isArray(v)) return [];
  const out = v.map(element).filter(e => e !== undefined);
  return out.length === v.length && out.every((e, i) => e === v[i]) ? v : out;
};
const textElement: Fix = v => text('')(v) || undefined;

// Applies the fixes to the fields that are present. `required` ones are fixed
// even when absent.
const object = (required: Record<string, Fix>, optional: Record<string, Fix> = {}): Fix => v => {
  if (!isObject(v)) return undefined;
  const changes: Record<string, any> = {};
  let changed = false;
  const apply = (key: string, fix: Fix) => {
    const fixed = fix(v[key]);
    if (fixed !== v[key]) {
      changes[key] = fixed;
      changed = true;
    }
  };
  Object.entries(required).forEach(([key, fix]) => apply(key, fix));
  Object.entries(optional).forEach(([key, fix]) => {
    if (v[key] !== undefined && v[key] !== null) apply(key, fix);
  });
  return changed ? { ...v, ...changes } : v;
};

const selectedExtra = object({ id: text(), name: nameText('Adicional'), price: number(), quantity });
const productExtra = object({ id: text(), name: nameText('Adicional'), price: number() }, { maxQuantity: number(10) });
const comboPiece = object({ flavorName: nameText('Sabor'), pieces: number(1) });
const halves: Fix = v =>
  isObject(v) && typeof v.flavor1 === 'string' && typeof v.flavor2 === 'string' ? v : undefined;

const fixProduct = object(
  { id: text(), name: nameText(NAMELESS_ITEM), price: number() },
  {
    description: text(),
    promoPrice: number(undefined),
    cartOfferPrice: number(undefined),
    salesCount: number(),
    totalPieces: number(undefined),
    categoryIds: list(textElement),
    imageUrl: text(),
    isAvailable: bool,
    ingredients: list(textElement),
    tags: list(textElement),
    salesSuccessRate: text(),
    halfAndHalfFlavors: list(textElement),
    extras: list(productExtra),
    categoryDisplayOrder: v => (isObject(v) ? v : undefined)
  }
);
const product: Fix = v => fixProduct(isObject(v) ? v : {});

const orderItem = object(
  { product, quantity },
  {
    notes: text(),
    removedIngredients: list(textElement),
    comboFlavors: list(comboPiece),
    halfAndHalf: halves,
    extras: list(selectedExtra),
    hashiCount: number(),
    isCartOffer: bool
  }
);

export function normalizeOrderItems(items: unknown): OrderItem[] {
  return list(orderItem)(items);
}

const kit = object({}, { shoyuSachets: number(), wasabiPortions: number(), gengibrePortions: number(), guardanapos: number() });

export function normalizeKit(value: unknown): KitAutoIncluded | undefined {
  return kit(value);
}
