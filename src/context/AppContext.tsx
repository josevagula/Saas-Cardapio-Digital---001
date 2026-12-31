import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import { VisualConfig, Category, Product, Order, Coupon, CustomerInfo, SalesAnalytics, OrderItem, OrderStatus, PaymentMethod, DeliveryMethod, SelectedExtra } from '../types';
import {
  INITIAL_VISUAL_CONFIG,
  INITIAL_CATEGORIES,
  INITIAL_PRODUCTS,
  INITIAL_ORDERS,
  INITIAL_COUPONS,
  INITIAL_CUSTOMERS,
  INITIAL_ANALYTICS,
  BLANK_VISUAL_CONFIG,
  BLANK_ANALYTICS,
  DEFAULT_LOYALTY_CONFIG
} from '../data/mockData';
import { useAuth } from './AuthContext';
import {
  fetchWorkspace,
  fetchSubscriptionStatus,
  type BillingInfo,
  fetchPublicMenuBySlug,
  insertPublicOrder,
  incrementProductSales,
  recordCustomerOrder,
  assignOrderNumber,
  creditOrderLoyaltyRpc,
  reverseOrderLoyaltyRpc,
  redeemLoyaltyRewardRpc,
  syncOrderRevenueRpc,
  removeOrderRevenueRpc,
  fetchLoyaltyRedemptions,
  fetchLoyaltyRedeemedByPhone,
  syncCategories,
  syncProducts,
  purgeTrashedProduct,
  syncOrders,
  deleteOrderRow,
  syncCoupons,
  syncCustomers,
  syncVisualConfig,
  syncAnalytics,
  fetchOrderById
} from '../lib/workspaceRepo';
import { supabase } from '../lib/supabase';
import { loadWithRetry } from '../lib/publicMenuLoad';
import { subscribeWithCard, cancelSubscription, type CardPaymentInput } from '../lib/billing';
import { abandonPendingSaves, retryUntilSuccess, getSyncPendingCount } from '../lib/retry';
import { createAccountGate, closeGate, openGate, isCurrentLoad, type AccountGate } from '../lib/accountGate';
import { createSyncState, resetSyncState, enqueueTableSync, type SyncState } from '../lib/syncHelpers';
import { buildFallbackPromoReport } from '../lib/promoFallback';
import { API_BASE } from '../lib/apiBase';
import { computeRealSalesSummary, computeRealUnitsSoldByProductId } from '../utils/salesStats';
import { safeMap } from '../utils/safeMap';
import { calculatePointsEarned, hasUnlockedReward, pointsAfterRedemption, computeLoyaltyByPhone, buildLoyaltyHistory, type CustomerLoyaltyStats, type LoyaltyHistoryItem } from '../utils/loyalty';
import { formatOrderCode, computeCartTotals, newCustomerId } from '../utils/formatters';
import { handleOrderReceivedForPrinting, handleOrderConfirmedForPrinting } from '../lib/printing/printBridge';
import { setWatchedPrinters } from '../lib/printing/printService';
import { orderLocalDate } from '../components/financial/financeData';

// Maps profiles.subscription_status (written by the asaas-webhook Edge
// Function: incomplete, trialing, active, past_due, canceled) onto the simple
// active/cancelled flag the dashboard UI locks/unlocks on. A cancelled
// subscription keeps access until the end of the period already paid (or of
// the free trial), like any regular subscription site.
// billing_exempt accounts (cortesia) are never locked, even when one that
// chose to pay its custom price (Komy Sushi) is overdue.
const mapSubscriptionStatus = (status: string, periodEnd: string | null = null, exempt = false): 'active' | 'cancelled' => {
  if (exempt || status === 'exempt' || status === 'trialing' || status === 'active') return 'active';
  if (status === 'canceled' && periodEnd && new Date(periodEnd).getTime() > Date.now()) return 'active';
  return 'cancelled';
};

// Maps each admin dashboard currentView onto a real URL path, so the address
// bar and the browser's back/forward buttons reflect which section is open.
// Purely a URL/history concern: it doesn't change what's rendered, only
// what's synced to/from window.location.pathname (via history.pushState).
// Deep links/refreshes on these paths work on GitHub Pages' static hosting
// thanks to the public/404.html + index.html redirect pair (see those files).
const VIEW_TO_PATH: Record<string, string> = {
  dashboard: '/dashboard',
  orders: '/dashboard/pedidos',
  menu_manager: '/dashboard/cardapio',
  customers: '/dashboard/clientes-fidelidade',
  financial: '/dashboard/financeiro-cupons',
  markets: '/dashboard/mercados',
  analytics_advanced: '/dashboard/analytics',
  printing: '/dashboard/impressao',
  customizer: '/dashboard/personalizacao',
  tutorials: '/dashboard/tutoriais'
};
const PATH_TO_VIEW: Record<string, string> = {
  ...Object.fromEntries(Object.entries(VIEW_TO_PATH).map(([view, path]) => [path, view])),
  // The Sushi AI Studio screen left the menu (its server isn't online); old
  // links to it open the Dashboard. AISmartAssistant.tsx is kept, unused.
  '/dashboard/ai-studio': 'dashboard'
};

// Same idea for the logged-out public screens. 'landing' has no dedicated
// path (root '/' is landing's implicit path).
const PUBLIC_VIEW_TO_PATH: Record<string, string> = {
  login: '/login',
  trial: '/cadastro',
  terms: '/termos',
  privacy: '/privacidade'
};
export type PublicView = 'landing' | 'login' | 'trial' | 'terms' | 'privacy';
// Termos de Uso e Política de Privacidade abrem para qualquer visitante,
// logado ou não (App.tsx os mostra antes da checagem de login).
export const isLegalView = (view: string) => view === 'terms' || view === 'privacy';
const PATH_TO_PUBLIC_VIEW: Record<string, string> = Object.fromEntries(
  Object.entries(PUBLIC_VIEW_TO_PATH).map(([view, path]) => [path, view])
);

interface AppContextType {
  visualConfig: VisualConfig;
  setVisualConfig: React.Dispatch<React.SetStateAction<VisualConfig>>;
  categories: Category[];
  setCategories: React.Dispatch<React.SetStateAction<Category[]>>;
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
  orders: Order[];
  setOrders: React.Dispatch<React.SetStateAction<Order[]>>;
  coupons: Coupon[];
  setCoupons: React.Dispatch<React.SetStateAction<Coupon[]>>;
  customers: CustomerInfo[];
  setCustomers: React.Dispatch<React.SetStateAction<CustomerInfo[]>>;
  analytics: SalesAnalytics;
  setAnalytics: React.Dispatch<React.SetStateAction<SalesAnalytics>>;
  
  // Navigation & Session
  currentView: string;
  setCurrentView: (view: string) => void;
  isAdmin: boolean;
  setIsAdmin: (isAdmin: boolean) => void;
  loggedIn: boolean;
  setLoggedIn: (loggedIn: boolean) => void;
  // True while the Supabase session is still being verified (e.g. right
  // after a page reload) — lets App.tsx show a loading screen instead of
  // flashing the login/landing screen before a real session is confirmed.
  authLoading: boolean;
  // False while a public menu link's real data (or a signed-in account's
  // workspace) is still loading from Supabase — gates the public menu screen
  // so it never flashes this browser's stale/cached data for a *different*
  // restaurant before the correct one arrives.
  workspaceReady: boolean;
  // True once a public menu link (?menu=<slug>) has finished loading and no
  // restaurant matches that slug — lets App.tsx show a "link inválido" error
  // screen instead of an empty/blank cardápio.
  publicMenuNotFound: boolean;
  // True when the public menu couldn't be loaded (connection/server failure)
  // after a few tries — retryPublicMenu starts over.
  publicMenuError: boolean;
  retryPublicMenu: () => void;
  currentPlan: 'basic' | 'pro' | 'premium';
  setCurrentPlan: (plan: 'basic' | 'pro' | 'premium') => void;
  // Billing status of the current account's real Asaas subscription, mapped
  // down to a simple lock/unlock flag. When 'cancelled', the admin dashboard
  // renders blurred with a renewal prompt until renewPlan() is called.
  planStatus: 'active' | 'cancelled';
  // The raw profiles.subscription_status value straight from Supabase (set by asaas-webhook)
  // (e.g. 'trialing', 'incomplete', 'canceled'…) — lets PlanRenewalOverlay
  // tell "never subscribed yet" (incomplete) apart from "was active, now
  // cancelled" and show the right copy for each.
  subscriptionStatusRaw: string;
  // profiles.subscription_current_period_end: when access ends after a
  // cancellation (end of the paid month or of the free trial).
  subscriptionPeriodEnd: string | null;
  // Monthly price a cortesia account may choose to pay (null = none).
  customPlanPrice: number | null;
  confirmingCheckout: boolean;
  cancelPlan: () => Promise<void>;
  renewPlan: (card: CardPaymentInput) => Promise<{ firstChargeDate: string }>;
  // Public (logged-out) marketing screens: landing, login, trial signup
  publicView: PublicView;
  setPublicView: (view: PublicView) => void;
  // Enters the admin dashboard for an already-authenticated Supabase user
  // (called after a successful signInWithPassword()).
  enterAdminDashboard: () => void;
  // Shows the built-in mock dataset in the admin dashboard for prospects
  // trying the product from the landing page. Never reads or writes a real
  // Supabase account's data, even if one happens to be signed in already.
  enterDemoMode: () => void;
  // True only while showing the built-in "Demonstração" mock dataset — lets
  // screens like the dashboard tell a real account's (possibly all-zero)
  // data apart from the demo's intentionally impressive mock numbers.
  isDemoMode: boolean;

  // Shopping Cart & Checkout
  cart: OrderItem[];
  addToCart: (product: Product, quantity?: number, notes?: string, removedIngredients?: string[], extras?: SelectedExtra[], isCartOffer?: boolean) => void;
  // Both take the cart line's index: the same product can sit on several
  // lines (different extras/notes, or a bump-offer line at its own price).
  removeFromCart: (lineIndex: number) => void;
  updateCartQuantity: (lineIndex: number, quantity: number) => void;
  clearCart: () => void;
  appliedCoupon: Coupon | null;
  applyCouponCode: (code: string) => { success: boolean; message: string };
  removeCoupon: () => void;
  createOrder: (customer: { name: string; phone: string; address?: string; email?: string }, deliveryMethod: DeliveryMethod, paymentMethod: PaymentMethod, cashChangeInfo?: { needsChange?: boolean; changeAmount?: string }) => Promise<Order>;

  // AI Actions
  generateAIDescription: (productName: string, category: string, ingredients: string[]) => Promise<{ description: string; copy: string; keywords: string[] }>;
  suggestAICombos: () => Promise<any>;
  analyzeAISales: () => Promise<any>;

  // Management functions
  addProduct: (product: Omit<Product, 'id' | 'salesCount'>) => void;
  updateProduct: (product: Product) => void;
  deleteProduct: (id: string) => void;
  // Lixeira: products deleted from the Cardápio, restorable until purged.
  trashedProducts: Product[];
  restoreProduct: (id: string) => void;
  purgeProduct: (id: string) => void;
  reorderProductInCategory: (productId: string, direction: -1 | 1, categoryId: string) => void;
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  deleteOrder: (orderId: string) => void;
  // Admin-only edit of an order's content (items, customer, payment,
  // address…). Refused for archived orders, which are read-only history.
  updateOrder: (orderId: string, changes: Partial<Order>) => boolean;
  // Moves completed orders into "Pedidos Arquivados" (or back out). Display
  // only — status stays 'delivered', so loyalty/receitas/analytics are kept.
  archiveOrders: (orderIds: string[]) => void;
  unarchiveOrder: (orderId: string) => void;
  // Refetches an order until its sequential order_number lands (assigned by
  // a separate RPC shortly after checkout — see the orders realtime INSERT
  // handler below) when it's still missing locally, so printing/sharing an
  // order moments after it arrives shows PED-00xx instead of falling back
  // to the raw internal id. Resolves immediately with the same order if it
  // already has a number.
  ensureOrderNumber: (order: Order) => Promise<Order>;
  // Per-phone points/order count/last order date derived ONLY from orders in
  // Pedidos Concluídos (minus redemptions) — the numbers Clientes &
  // Fidelidade shows, instead of the stored customers columns.
  loyaltyByPhone: Record<string, CustomerLoyaltyStats>;
  redeemReward: (customerPhone: string) => Promise<{ success: boolean; message: string }>;
  fetchCustomerLoyaltyHistory: (customerPhone: string) => Promise<LoyaltyHistoryItem[]>;
  addCoupon: (coupon: Coupon) => void;
  deleteCoupon: (code: string) => void;
  addCategory: (category: Omit<Category, 'id'>) => Category;
  updateCategory: (category: Category) => void;
  deleteCategory: (id: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  // Identifies which Supabase account (if any) is signed in, so this
  // browser's saved workspace data can be isolated per account below —
  // otherwise two accounts sharing a device/browser would see each other's
  // (or the built-in demo's) products/orders/etc.
  const { user, loading: authLoading, sessionEnded } = useAuth();
  const userId = user?.id ?? null;
  // Present only on a public menu link (?menu=<slug>) — resolves to that
  // specific account's data via Supabase below, regardless of who's viewing
  // it or whether they're signed in at all.
  const publicMenuSlug = new URLSearchParams(window.location.search).get('menu');

  // Restore states from localStorage or use initial mock data
  const [visualConfig, setVisualConfig] = useState<VisualConfig>(() => {
    const saved = localStorage.getItem('sushi_visual_config');
    if (saved) {
      try {
        const config = JSON.parse(saved);
        if (!config.establishmentName || config.establishmentName.includes('Burger') || config.establishmentName.includes('Grill') || config.establishmentName === 'Sushi Gourmet') {
          config.establishmentName = 'Sushi & Temaki';
        }
        if (config.primaryColor === '#EC4899' || config.primaryColor === '#D85A30' || config.primaryColor === '#042C53' || config.primaryColor === '#2563EB') {
          config.primaryColor = '#F97316';
        }
        config.themeMode = 'dark';
        if (!config.menuSlug || config.menuSlug === 'sushi-burger') {
          config.menuSlug = 'delivery-sushi';
        }
        config.deliveryFee = typeof config.deliveryFee === 'number' && !isNaN(config.deliveryFee) ? config.deliveryFee : (parseFloat(config.deliveryFee as any) || 0);
        localStorage.setItem('sushi_visual_config', JSON.stringify(config));
        return config;
      } catch (e) {
        console.error(e);
      }
    }
    return INITIAL_VISUAL_CONFIG;
  });

  const [categories, setCategories] = useState<Category[]>(() => {
    const saved = localStorage.getItem('sushi_categories');
    if (saved) {
      try {
        const parsed: Category[] = JSON.parse(saved);
        if (parsed.some(c => c.name.toLowerCase().includes('burguer') || c.name.toLowerCase().includes('artesanal'))) {
          localStorage.setItem('sushi_categories', JSON.stringify(INITIAL_CATEGORIES));
          return INITIAL_CATEGORIES;
        }
        return parsed;
      } catch (e) { console.error(e); }
    }
    return INITIAL_CATEGORIES;
  });

  const [products, setProducts] = useState<Product[]>(() => {
    const saved = localStorage.getItem('sushi_products');
    if (saved) {
      try {
        const parsed: Product[] = JSON.parse(saved);
        if (parsed.some(p => p.name.toLowerCase().includes('burguer') || p.name.toLowerCase().includes('cheddar') || p.name.toLowerCase().includes('smash'))) {
          localStorage.setItem('sushi_products', JSON.stringify(INITIAL_PRODUCTS));
          return INITIAL_PRODUCTS;
        }
        return parsed.map(p => ({
          ...p,
          price: typeof p.price === 'number' && !isNaN(p.price) ? p.price : (parseFloat(p.price as any) || 0),
          promoPrice: p.promoPrice !== undefined && p.promoPrice !== null && !isNaN(parseFloat(p.promoPrice as any)) ? parseFloat(p.promoPrice as any) : undefined,
          ingredients: Array.isArray(p.ingredients) ? p.ingredients : [],
          tags: Array.isArray(p.tags) ? p.tags : []
        }));
      } catch (e) { console.error(e); }
    }
    return INITIAL_PRODUCTS;
  });
  // Kept apart from `products` so every screen that lists or sells products
  // keeps seeing only active ones. Rows are trashed server-side by the
  // products sync's DELETE (see purgeTrashedProduct in workspaceRepo).
  const [trashedProducts, setTrashedProducts] = useState<Product[]>([]);

  const [orders, setOrders] = useState<Order[]>(() => {
    const saved = localStorage.getItem('sushi_orders');
    if (saved) {
      try {
        const parsed: Order[] = JSON.parse(saved);
        // Old demo seed only ever contained these 5 orders — refresh browsers
        // still holding that stale snapshot to the fuller current seed.
        const oldDemoIds = new Set(['LUV-4008', 'LUV-4009', 'LUV-4010', 'LUV-4011', 'LUV-4012']);
        const isStaleDemoSeed = parsed.length > 0 && parsed.every(o => oldDemoIds.has(o.id));
        if (isStaleDemoSeed || parsed.some(o => o.items?.some(i => i.product?.name?.toLowerCase().includes('burguer')))) {
          localStorage.setItem('sushi_orders', JSON.stringify(INITIAL_ORDERS));
          return INITIAL_ORDERS;
        }
        return parsed;
      } catch (e) { console.error(e); }
    }
    return INITIAL_ORDERS;
  });

  const [coupons, setCoupons] = useState<Coupon[]>(() => {
    const saved = localStorage.getItem('sushi_coupons');
    return saved ? JSON.parse(saved) : INITIAL_COUPONS;
  });

  const [customers, setCustomers] = useState<CustomerInfo[]>(() => {
    const saved = localStorage.getItem('sushi_customers');
    if (saved) {
      try {
        const parsed: CustomerInfo[] = JSON.parse(saved);
        // Filter out test data entries
        const clean = parsed.filter(c => c.name && !/^[0-9a-zA-Z]{3,6}$/.test(c.name) && c.name.length > 2 && c.name !== "23413" && c.name !== "12312" && c.name !== "gdfg" && c.name !== "dfgd" && c.name !== "fafds");
        // Old demo seed only ever contained these 6 customers — refresh
        // browsers still holding that stale snapshot to the fuller current seed.
        const oldDemoIds = new Set(['cust-1', 'cust-2', 'cust-3', 'cust-4', 'cust-5', 'cust-6']);
        const isStaleDemoSeed = clean.length > 0 && clean.every(c => oldDemoIds.has(c.id));
        if (isStaleDemoSeed) {
          localStorage.setItem('sushi_customers', JSON.stringify(INITIAL_CUSTOMERS));
          return INITIAL_CUSTOMERS;
        }
        if (clean.length > 0) return clean;
      } catch (e) {
        console.error(e);
      }
    }
    return INITIAL_CUSTOMERS;
  });

  // Points already spent on redemptions per customer phone (loyalty ledger
  // 'redeem' entries) — the only thing besides delivered orders that
  // loyaltyByPhone needs. Loaded with the workspace; bumped locally on redeem.
  const [redeemedByPhone, setRedeemedByPhone] = useState<Record<string, number>>({});
  const loyaltyByPhone = useMemo(() => computeLoyaltyByPhone(orders, redeemedByPhone), [orders, redeemedByPhone]);

  const [analytics, setAnalytics] = useState<SalesAnalytics>(() => {
    const saved = localStorage.getItem('sushi_analytics');
    return saved ? JSON.parse(saved) : INITIAL_ANALYTICS;
  });

  // Flow control states
  const [currentView, setCurrentView] = useState<string>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('menu')) return 'public_menu';
    // A dashboard path on load (reload, or a direct/bookmarked link) opens
    // straight into that section instead of always defaulting to 'dashboard'.
    const viewFromPath = PATH_TO_VIEW[window.location.pathname];
    return viewFromPath ?? 'home';
  });
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    return !urlParams.has('menu');
  }); 
  const [loggedIn, setLoggedIn] = useState<boolean>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.has('menu');
  });
  const [currentPlan, setCurrentPlan] = useState<'basic' | 'pro' | 'premium'>('premium');
  const [planStatus, setPlanStatus] = useState<'active' | 'cancelled'>(() => {
    return localStorage.getItem('sushi_plan_status') === 'cancelled' ? 'cancelled' : 'active';
  });
  const [subscriptionStatusRaw, setSubscriptionStatusRaw] = useState<string>('active');
  const [subscriptionPeriodEnd, setSubscriptionPeriodEnd] = useState<string | null>(null);
  // profiles.billing_custom_price of a cortesia account that may pay it
  // voluntarily (Komy Sushi): shows "Pagar plano" instead of "Plano cortesia".
  const [customPlanPrice, setCustomPlanPrice] = useState<number | null>(null);
  const applyBilling = (b: BillingInfo) => {
    setPlanStatus(mapSubscriptionStatus(b.status, b.periodEnd, b.exempt));
    setSubscriptionStatusRaw(b.status);
    setSubscriptionPeriodEnd(b.periodEnd);
    setCustomPlanPrice(b.customPrice);
  };
  // True while waiting for Asaas to confirm a checkout the user just completed.
  const [confirmingCheckout, setConfirmingCheckout] = useState(false);
  const [publicView, setPublicView] = useState<PublicView>(() => {
    const pathname = window.location.pathname;
    const viewFromPath = PATH_TO_PUBLIC_VIEW[pathname];
    if (viewFromPath) return viewFromPath as PublicView;
    // A dashboard link opened while logged out (or before the session is
    // confirmed) goes straight to the login screen instead of the landing
    // page — if a session turns out to be active after all, the loggedIn
    // check in App.tsx skips these public screens entirely anyway.
    if (PATH_TO_VIEW[pathname]) return 'login';
    return 'landing';
  });

  // Shopping Cart State
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);

  const safeSetLocalStorage = (key: string, value: any) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn(`Failed to write ${key} to localStorage:`, err);
    }
  };

  // Workspace data (visual config, catalog, orders, etc.) lives in Supabase,
  // scoped to the signed-in account, once one is known — real, persistent
  // storage instead of a browser-local blob, and isolated per account so a
  // second account signing in on the same device never sees the first
  // account's (or the built-in demo's) data. Anonymous browsing (the public
  // menu preview / landing page, no Supabase session) keeps using the old
  // flat localStorage keys below, since there's no account to save under.
  const scopedKey = (base: string) => `sushi_${base}`;
  const [workspaceReady, setWorkspaceReady] = useState(false);
  // Mirrors workspaceReady but as a ref, mutated synchronously, so every
  // "sync local state to Supabase" effect below can gate on it even during
  // the very commit where `userId` changes. workspaceReady itself is a
  // useState value: when userId flips from null to a real id, the effect
  // below calls setWorkspaceReady(false), but React doesn't apply that until
  // the *next* render — so any sync effect that also fires in this same
  // commit (because `userId` is in its own dependency array) still reads the
  // *previous* render's workspaceReady=true and fires a Supabase sync using
  // whatever local state (stale localStorage/demo defaults) happened to be
  // sitting in `products`/`categories`/etc. before the real fetch resolved.
  // That raced deletion is what corrupted a real account's data in
  // production (see 2026-08-15 incident). Comparing this ref's value against
  // the current-render `userId` instead closes the gap: the ref is mutated
  // (not just scheduled) before the account-loading effect below awaits
  // fetchWorkspace, and effects run in declaration order within a commit, so
  // every later effect in this same pass already sees the updated ref.
  // (See accountGate.ts: it also throws away a load that finishes after the
  // gate closed again.)
  const syncGateRef = useRef<AccountGate>(createAccountGate());
  // True while local state holds the Demonstração's sample data and no load
  // of the account has started since. Entering the panel then must re-read
  // the account (accountReload) even if the signed-in user never changed.
  const demoDataInStateRef = useRef(false);
  const [accountReload, setAccountReload] = useState(0);
  // The account whose panel was last open in this tab (null = none).
  const openAccountRef = useRef<string | null>(null);
  // The account in the panel is no longer the signed-in one: it left, its
  // session ended, or another one took over. Without a session nothing can be
  // saved, so the panel must close instead of accepting edits that would only
  // exist in this browser (tarefa 009).
  const leaveAccount = () => {
    abandonPendingSaves();
    if (userId || isDemoMode) return;
    setIsAdmin(true);
    setLoggedIn(false);
    setCurrentView('home');
    if (sessionEnded) setPublicView('login');
  };
  // The exact Order objects last confirmed saved in Supabase, by id. The
  // orders sync effect upserts only orders whose object differs from this
  // (i.e. changed locally since) instead of the whole history: each order's
  // `items` embeds full products with their photos, so one real account's
  // full upsert reached ~12MB and was timing out (500/502/524) on almost
  // every save — archiving/status changes looked saved but reverted on reload.
  const syncedOrdersRef = useRef<Map<string, Order>>(new Map());
  // Same idea for products: the Product objects last confirmed saved, by id,
  // so the products sync effect upserts only what changed and deletes only
  // ids explicitly removed (see syncProducts in workspaceRepo for why the
  // old full upsert + prune was losing newly added products).
  // productsSyncQueueRef runs those saves one at a time, in order, so an
  // older in-flight save can never land after (and overwrite) a newer one.
  const syncedProductsRef = useRef<Map<string, Product>>(new Map());
  const productsSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Categories, coupons and customers (tarefa 004): same diff-based save as
  // products, but the state also records which account it belongs to and the
  // keys the owner explicitly deleted. A save only ever deletes those keys —
  // never "whatever isn't in the local list" (which wiped real rows when the
  // list came empty or cut at 1000). Reset on every account load, when the
  // sync gate closes and on entering the Demonstração (see resetTableSyncs).
  const categoriesSyncRef = useRef<SyncState<Category>>(createSyncState<Category>());
  const couponsSyncRef = useRef<SyncState<Coupon>>(createSyncState<Coupon>());
  const customersSyncRef = useRef<SyncState<CustomerInfo>>(createSyncState<CustomerInfo>());
  const resetTableSyncs = (ownerId: string | null, loaded?: { categories: Category[]; coupons: Coupon[]; customers: CustomerInfo[] }) => {
    resetSyncState(categoriesSyncRef.current, ownerId, loaded?.categories ?? [], c => c.id);
    resetSyncState(couponsSyncRef.current, ownerId, loaded?.coupons ?? [], c => c.code);
    resetSyncState(customersSyncRef.current, ownerId, loaded?.customers ?? [], c => c.id);
  };
  // True only while showing the landing page's "Demonstração" mock dataset.
  // Guards every sync-to-Supabase/localStorage effect below so demo
  // interactions never leak into (or read from) a real signed-in account.
  const [isDemoMode, setIsDemoMode] = useState(false);
  // The restaurant account that owns the currently-viewed public menu link
  // (resolved from the slug below) — lets createOrder() save a customer's
  // order under that specific restaurant even though the customer has no
  // account/session of their own.
  const [publicMenuOwnerId, setPublicMenuOwnerId] = useState<string | null>(null);
  // See publicMenuNotFound in the context type above.
  const [publicMenuNotFound, setPublicMenuNotFound] = useState(false);
  const [publicMenuError, setPublicMenuError] = useState(false);
  const [publicMenuAttempt, setPublicMenuAttempt] = useState(0);
  const retryPublicMenu = () => setPublicMenuAttempt(n => n + 1);

  // A public menu link resolves by slug, independent of any signed-in
  // session — takes priority over the account-based load below so a
  // customer browsing someone else's restaurant never sees their own
  // account's data (or vice versa). Its own effect, so the login check
  // finishing doesn't download the whole menu a second time.
  useEffect(() => {
    if (!publicMenuSlug) return;
    setIsDemoMode(false);
    setWorkspaceReady(false);
    setPublicMenuNotFound(false);
    setPublicMenuError(false);
    const controller = new AbortController();
    loadWithRetry(signal => fetchPublicMenuBySlug(publicMenuSlug, signal), { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (data) {
        setPublicMenuOwnerId(data.ownerId);
        setVisualConfig(data.visualConfig);
        setCategories(data.categories);
        setProducts(data.products);
        setCoupons(data.coupons);
      } else {
        setPublicMenuNotFound(true);
      }
      setWorkspaceReady(true);
    }).catch(err => {
      if (controller.signal.aborted) return;
      console.error('Cardápio público não carregou:', err);
      setPublicMenuError(true);
      setWorkspaceReady(true);
    });
    return () => controller.abort();
  }, [publicMenuSlug, publicMenuAttempt]);

  useEffect(() => {
    if (publicMenuSlug || authLoading) return;
    // Gate already open for this account: its data is loaded, nothing to do.
    // (While a load is still running the gate is closed, so it starts over.)
    if (syncGateRef.current.openFor === userId) {
      setWorkspaceReady(true);
      return;
    }
    // Close the sync gate immediately (synchronous ref mutation) before
    // anything async happens, so no sync effect can fire against the
    // outgoing user's stale local state while this user's real data loads.
    const epoch = closeGate(syncGateRef.current);
    demoDataInStateRef.current = false;
    resetTableSyncs(null);
    if (openAccountRef.current && openAccountRef.current !== userId) leaveAccount();
    openAccountRef.current = userId;

    if (userId) {
      // A persisted Supabase session (e.g. after a page refresh) means this
      // browser is already signed in to a real account — go straight to the
      // dashboard instead of the landing page. The only way back to the
      // landing page is the explicit "Sair da Sessão" logout button.
      setIsDemoMode(false);
      setIsAdmin(true);
      setLoggedIn(true);
      setCurrentView(prev => (prev === 'home' || prev === 'public_menu') ? 'dashboard' : prev);
      setWorkspaceReady(false);

      // workspaceReady (and syncGateRef, see its declaration above)
      // gates every "sync local state to Supabase" effect below, and those
      // effects delete any row missing from local state — so on a failed
      // load we must retry rather than ever flip it to true with
      // partial/empty local state, which would get mirrored back to
      // Supabase as real deletions.
      return retryUntilSuccess(async () => {
        if (!isCurrentLoad(syncGateRef.current, epoch)) return;
        await Promise.all([fetchWorkspace(userId), fetchLoyaltyRedeemedByPhone(userId)]).then(([data, redeemed]) => {
          // Another account or the Demonstração took over meanwhile.
          if (!isCurrentLoad(syncGateRef.current, epoch)) return;
          setRedeemedByPhone(redeemed);
          setVisualConfig(data.visualConfig ?? BLANK_VISUAL_CONFIG);
          setCategories(data.categories);
          const activeProducts = data.products.filter(p => !p.deletedAt);
          syncedProductsRef.current = new Map(activeProducts.map(p => [p.id, p]));
          setProducts(activeProducts);
          setTrashedProducts(data.products.filter(p => p.deletedAt));
          syncedOrdersRef.current = new Map(data.orders.map(o => [o.id, o]));
          setOrders(data.orders);
          setCoupons(data.coupons);
          setCustomers(data.customers);
          resetTableSyncs(userId, data);
          setAnalytics(data.analytics ?? BLANK_ANALYTICS);
          applyBilling(data.billing);
          setWorkspaceReady(true);
          openGate(syncGateRef.current, userId, epoch);
        });
      }, { isSave: false });
    }
    setRedeemedByPhone({});
    setWorkspaceReady(true);
    openGate(syncGateRef.current, userId, epoch);
  }, [userId, authLoading, publicMenuSlug, accountReload]);

  // The browser lands back here with ?checkout=... after the Asaas Checkout
  // (or ?billing=... from older links) — re-check the real subscription
  // status right away instead of waiting for the next full reload, then strip
  // the marker so a page refresh doesn't re-trigger this.
  useEffect(() => {
    if (!userId || !workspaceReady) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('checkout') && !params.has('billing')) return;

    // After a successful checkout, Asaas' CHECKOUT_PAID webhook usually lands
    // a few seconds later — keep re-checking (up to ~60s) instead of showing
    // "Pagamento pendente" to someone who just added their card.
    const waitForWebhook = params.get('checkout') === 'success';
    let cancelled = false;
    let attempts = 0;
    const check = () => {
      fetchSubscriptionStatus(userId)
        .then((billing) => {
          if (cancelled) return;
          applyBilling(billing);
          const { status } = billing;
          const stillPending = status === 'incomplete' || status === 'canceled' || status === 'past_due';
          if (waitForWebhook && stillPending && ++attempts < 20) {
            setTimeout(check, 3000);
          } else {
            setConfirmingCheckout(false);
          }
        })
        .catch(err => {
          console.error('Falha ao atualizar status da assinatura:', err);
          if (!cancelled) setConfirmingCheckout(false);
        });
    };
    if (waitForWebhook) setConfirmingCheckout(true);
    check();

    params.delete('checkout');
    params.delete('billing');
    const newSearch = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${newSearch ? `?${newSearch}` : ''}`);
    return () => {
      cancelled = true;
      setConfirmingCheckout(false);
    };
  }, [userId, workspaceReady]);

  // Reflect the open admin dashboard section into the URL path, so the
  // address bar and the browser's back/forward buttons match what's on
  // screen. Only touches window.location — never affects what's rendered
  // (currentView stays the single source of truth for that). Only active
  // while actually logged in — the public-view effect below owns the URL
  // for the logged-out screens (landing/login/cadastro).
  useEffect(() => {
    if (authLoading || !loggedIn) return;
    // Termos/Privacidade abertos por alguém logado: a URL é da página legal.
    if (isLegalView(publicView)) return;
    const targetPath = isAdmin ? (VIEW_TO_PATH[currentView] ?? '') : '';
    if (window.location.pathname === targetPath) return;
    if (targetPath) {
      window.history.pushState(null, '', targetPath + window.location.search);
    } else if (window.location.pathname !== '/') {
      // Logged in but not showing a mapped dashboard section (e.g. "Visualizar
      // Cardápio" preview): drop a stale /dashboard/... path from the URL.
      window.history.replaceState(null, '', '/' + window.location.search);
    }
  }, [currentView, isAdmin, loggedIn, authLoading, publicView]);

  // Reflect the logged-out public screen (landing/login/cadastro) into the
  // URL path. Skipped once a real session is confirmed (`userId` set) even
  // before the `loggedIn` state has caught up, so a logged-in visitor
  // reloading a deep dashboard link never has the URL bounce to /login and
  // back — the effect above takes over as soon as loggedIn flips true.
  useEffect(() => {
    if (authLoading || userId) return;
    const targetPath = PUBLIC_VIEW_TO_PATH[publicView] ?? '/';
    if (window.location.pathname === targetPath) return;
    if (targetPath === '/') {
      window.history.replaceState(null, '', '/' + window.location.search);
    } else {
      window.history.pushState(null, '', targetPath + window.location.search);
    }
  }, [publicView, userId, authLoading]);

  // Picks up the browser's back/forward buttons: switches currentView or
  // publicView to match wherever the URL landed. A dashboard path visited
  // while logged out routes to the login screen instead.
  useEffect(() => {
    const handlePopState = () => {
      const pathname = window.location.pathname;
      const dashView = PATH_TO_VIEW[pathname];
      if (dashView) {
        if (!loggedIn) {
          setPublicView('login');
        } else {
          setCurrentView(dashView);
        }
        return;
      }
      const pubView = PATH_TO_PUBLIC_VIEW[pathname];
      if (pubView) {
        setPublicView(pubView as PublicView);
        return;
      }
      if (pathname === '/') setPublicView('landing');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [loggedIn]);

  // Sync state to Supabase (or, for anonymous/no-account browsing, to the
  // old flat localStorage keys) on modification — skipped until the
  // account-scoped workspace above has finished loading, so we never
  // overwrite a saved account's data with another account's stale state.
  useEffect(() => {
    // publicMenuSlug guard: while viewing ANY public menu (?menu=slug —
    // including the signed-in owner's own, e.g. testing their link in a
    // second tab of the same logged-in browser), `products`/`categories`/etc.
    // hold that *visited* restaurant's data, fetched anonymously. Without
    // this guard, a still-active session's userId made these effects mirror
    // that fetched data back to Supabase under the visitor's own account —
    // corrupting the visited restaurant's rows, and for products specifically,
    // double-counting sales_count alongside createOrder's own
    // incrementProductSales RPC call below.
    if (syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug) return;
    let cleanup: (() => void) | undefined;
    if (userId) {
      cleanup = retryUntilSuccess(() => syncVisualConfig(userId, visualConfig));
    } else {
      safeSetLocalStorage(scopedKey('visual_config'), visualConfig);
    }
    // Only brand the tab with the establishment's name once someone is
    // actually inside an account (dashboard) or viewing that account's
    // public menu — the SaaS's own landing/login/trial pages are shown
    // logged out and should just read "Zushy", not whatever establishment
    // name happens to be sitting in local state from a previous session.
    if (loggedIn && visualConfig.establishmentName) {
      document.title = `Zushy - ${visualConfig.establishmentName}`;
    } else {
      document.title = 'Zushy';
    }
    return cleanup;
  }, [visualConfig, workspaceReady, userId, isDemoMode, loggedIn, publicMenuSlug]);

  useEffect(() => {
    if (syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug) return;
    if (userId) {
      return retryUntilSuccess(() =>
        enqueueTableSync(categoriesSyncRef.current, userId, categories, c => c.id,
          (changed, removedIds) => syncCategories(userId, changed, removedIds),
          { resendAllOnReorder: true })
      );
    }
    safeSetLocalStorage(scopedKey('categories'), categories);
  }, [categories, workspaceReady, userId, isDemoMode, publicMenuSlug]);

  useEffect(() => {
    if (syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug) return;
    if (userId) {
      const synced = syncedProductsRef.current;
      const localIds = new Set(products.map(p => p.id));
      return retryUntilSuccess(() => {
        // The diff is taken when this save actually runs (after any earlier
        // queued one has finished), so e.g. a product added and then deleted
        // before its first save completed still gets deleted here.
        const run = productsSyncQueueRef.current.then(() => {
          const changed = products.filter(p => synced.get(p.id) !== p);
          const removedIds = [...synced.keys()].filter(id => !localIds.has(id));
          if (changed.length === 0 && removedIds.length === 0) return;
          return syncProducts(userId, changed, removedIds).then(() => {
            changed.forEach(p => synced.set(p.id, p));
            removedIds.forEach(id => synced.delete(id));
          });
        });
        productsSyncQueueRef.current = run.catch(() => {});
        return run;
      });
    }
    safeSetLocalStorage(scopedKey('products'), products);
  }, [products, workspaceReady, userId, isDemoMode, publicMenuSlug]);

  useEffect(() => {
    if (syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug) return;
    if (userId) {
      const synced = syncedOrdersRef.current;
      const changed = orders.filter(o => synced.get(o.id) !== o);
      if (changed.length === 0) return;
      return retryUntilSuccess(() =>
        syncOrders(userId, changed).then(() => {
          changed.forEach(o => synced.set(o.id, o));
        })
      );
    }
    safeSetLocalStorage(scopedKey('orders'), orders);
  }, [orders, workspaceReady, userId, isDemoMode, publicMenuSlug]);

  // Live "a new order just landed" signal — added for the Impressão module's
  // "Impressão automática ao receber pedido" (see lib/printing/printBridge.ts):
  // a customer places an order from their OWN browser, so without this the
  // admin's dashboard would only learn about it on a manual reload.
  //
  // INSERT only, deliberately — do NOT add an UPDATE listener here. This
  // admin's own status changes (updateOrderStatus) already update local
  // state directly and get pushed to Supabase by the syncOrders effect right
  // above; if this channel also listened for UPDATE, that same write would
  // echo back as a realtime event, setOrders() would produce a new array
  // reference even though nothing actually changed, which re-triggers the
  // syncOrders effect, which upserts again, which echoes again — an infinite
  // save loop (the "fica salvando toda hora" / stuck status transitions
  // regression from 2026-09-12). INSERT never re-fires for the same row, so
  // it can't cause that loop.
  //
  // The realtime payload's row content is deliberately NOT trusted for the
  // order itself — only its id is used, to then fetch that order fresh via
  // fetchOrderById (a plain REST select). `items` embeds a full product per
  // line (images included) and can be large; postgres_changes/logical
  // replication payloads have their own size ceiling, and when a big `items`
  // value didn't fully arrive, rowToOrder's `r.items || []` silently turned
  // it into an empty array — which syncOrders' upsert then happily wrote
  // back over the real data (the "pedidos sem itens" incident from
  // 2026-09-12: LUV-6653/LUV-9040 lost their items this way). A REST fetch
  // doesn't have that failure mode.
  //
  // visualConfigRef always holds the latest printingConfig without forcing
  // this effect (and the realtime channel) to resubscribe every time
  // visualConfig changes for an unrelated reason.
  const visualConfigRef = useRef(visualConfig);
  useEffect(() => { visualConfigRef.current = visualConfig; }, [visualConfig]);

  // assignOrderNumber (see workspaceRepo) is a separate RPC the customer's
  // checkout fires right after inserting the order row — anything that
  // fetches/prints an order right as it arrives can win that race and see
  // orderNumber still null, and formatOrderCode then falls back to the raw
  // id-based code instead of the real PED-00xx. assignOrderNumber's own
  // retryUntilSuccess commonly needs a first failed attempt (the order row
  // not visible yet) plus its ~2s backoff before a second attempt lands it,
  // so this polls for up to ~5s — comfortable room for that real-world
  // latency — before giving up and returning whatever it last saw. Shared by
  // the realtime INSERT handler below, the "Confirmado" auto-print, and the
  // manual Imprimir button (OrdersManager), since any of those can fire
  // within that same window.
  const ensureOrderNumber = async (order: Order): Promise<Order> => {
    if (order.orderNumber != null || !userId) return order;
    for (let attempt = 0; attempt < 11; attempt++) {
      const fresh = await fetchOrderById(userId, order.id);
      if (!fresh) return order;
      if (fresh.orderNumber != null || attempt === 10) {
        syncedOrdersRef.current.set(fresh.id, fresh);
        setOrders(prev => prev.map(o => (o.id === fresh.id ? fresh : o)));
        return fresh;
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    return order;
  };

  useEffect(() => {
    if (!isAdmin || !userId || isDemoMode || publicMenuSlug) return;
    const channel = supabase
      .channel(`orders-live-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders', filter: `user_id=eq.${userId}` }, (payload: any) => {
        const incomingId = payload.new?.id;
        if (!incomingId) return;
        fetchOrderById(userId, incomingId).then(async base => {
          if (!base) return null;
          syncedOrdersRef.current.set(base.id, base);
          setOrders(prev => (prev.some(o => o.id === base.id) ? prev : [base, ...prev]));
          return ensureOrderNumber(base);
        }).then(incoming => {
          if (!incoming) return;
          handleOrderReceivedForPrinting(incoming, formatOrderCode(incoming), visualConfigRef.current.printingConfig, visualConfigRef.current.logoUrl, visualConfigRef.current.establishmentName);
        }).catch(() => {
          // Couldn't confirm the full row — do nothing rather than risk
          // adding a hollow order to local state (which syncOrders would
          // then persist). The next fetchWorkspace/reload will pick it up.
        });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [isAdmin, userId, isDemoMode, publicMenuSlug]);

  // Keeps every saved printer's connection watched for the whole admin
  // session — deliberately global (not scoped to the Impressão screen's own
  // mount) so a printer comes back automatically after a page reload/
  // refresh no matter which screen the admin happens to land on. This also
  // hands the list to printService's watchdog (see setWatchedPrinters),
  // which is what actually gives a printer a second chance if the very
  // first reconnect attempt here fails — without it, one missed attempt
  // (e.g. the OS Bluetooth stack not fully ready right after load) left a
  // printer stuck "desconectado" until a manual reconnect.
  useEffect(() => {
    if (!isAdmin || isDemoMode || publicMenuSlug) return;
    const printers = visualConfig.printingConfig?.printers;
    if (!printers || printers.length === 0) return;
    setWatchedPrinters(printers.map(p => p.id));
  }, [isAdmin, isDemoMode, publicMenuSlug, visualConfig.printingConfig?.printers]);

  useEffect(() => {
    if (syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug) return;
    if (userId) {
      return retryUntilSuccess(() =>
        enqueueTableSync(couponsSyncRef.current, userId, coupons, c => c.code,
          (changed, removedCodes) => syncCoupons(userId, changed, removedCodes))
      );
    }
    safeSetLocalStorage(scopedKey('coupons'), coupons);
  }, [coupons, workspaceReady, userId, isDemoMode, publicMenuSlug]);

  useEffect(() => {
    if (syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug) return;
    if (userId) {
      return retryUntilSuccess(() =>
        enqueueTableSync(customersSyncRef.current, userId, customers, c => c.id,
          changed => syncCustomers(userId, changed))
      );
    }
    safeSetLocalStorage(scopedKey('customers'), customers);
  }, [customers, workspaceReady, userId, isDemoMode, publicMenuSlug]);

  useEffect(() => {
    if (syncGateRef.current.openFor !== userId || isDemoMode || publicMenuSlug) return;
    if (userId) {
      return retryUntilSuccess(() => syncAnalytics(userId, analytics));
    }
    safeSetLocalStorage(scopedKey('analytics'), analytics);
  }, [analytics, workspaceReady, userId, isDemoMode, publicMenuSlug]);

  useEffect(() => {
    safeSetLocalStorage('sushi_plan_status', planStatus);
  }, [planStatus]);

  // Warns before closing/refreshing the tab while a save to Supabase is
  // still mid-retry (e.g. a network blip) — without this, closing early
  // abandons that write silently: it never reaches Supabase, so nothing was
  // ever deleted, the change just never existed there in the first place.
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (getSyncPendingCount() > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // One-time cleanup: earlier versions of this app stored login credentials
  // (including the plaintext password) in localStorage as a mock auth system.
  // Auth is now handled entirely by Supabase, so purge any leftover copy.
  useEffect(() => {
    localStorage.removeItem('sushi_account_credentials');
  }, []);

  // Shopping Cart Handlers
  const addToCart = (product: Product, quantity = 1, notes = "", removedIngredients?: string[], extras?: SelectedExtra[], isCartOffer = false) => {
    setCart(prev => {
      // A line's extras are charged once per line (their quantity is picked
      // for the whole line), so merging a second "same product + extras"
      // into it would raise the quantity but drop the second set of extras
      // — undercharging. Lines with extras always stay separate.
      const hasExtras = (extras || []).length > 0;
      const existingIndex = hasExtras ? -1 : prev.findIndex(item =>
        item.product.id === product.id &&
        JSON.stringify(item.removedIngredients || []) === JSON.stringify(removedIngredients || []) &&
        JSON.stringify(item.extras || []) === JSON.stringify(extras || []) &&
        (item.notes || "") === (notes || "") &&
        !!item.isCartOffer === isCartOffer
      );
      if (existingIndex > -1) {
        return prev.map((item, idx) =>
          idx === existingIndex
            ? { ...item, quantity: item.quantity + quantity }
            : item
        );
      }
      return [...prev, { product, quantity, notes, removedIngredients, extras, ...(isCartOffer ? { isCartOffer: true } : {}) }];
    });
  };

  const removeFromCart = (lineIndex: number) => {
    setCart(prev => prev.filter((_, idx) => idx !== lineIndex));
  };

  const updateCartQuantity = (lineIndex: number, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(lineIndex);
      return;
    }
    setCart(prev => prev.map((item, idx) =>
      idx === lineIndex ? { ...item, quantity } : item
    ));
  };

  const clearCart = () => {
    setCart([]);
    setAppliedCoupon(null);
  };

  const applyCouponCode = (code: string) => {
    const coupon = coupons.find(c => c.code.toUpperCase() === code.toUpperCase() && c.active);
    if (!coupon) {
      return { success: false, message: "Cupom inválido ou expirado." };
    }
    
    // Calculate current cart total
    const { subtotal } = computeCartTotals(cart, 0, null);

    const minVal = typeof coupon.minOrderValue === 'number' && !isNaN(coupon.minOrderValue) ? coupon.minOrderValue : (parseFloat(coupon.minOrderValue as any) || 0);

    if (subtotal < minVal) {
      return { success: false, message: `O valor mínimo para este cupom é R$ ${minVal.toFixed(2)}.` };
    }

    setAppliedCoupon(coupon);
    return { success: true, message: "Cupom aplicado com sucesso!" };
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
  };

  // Id reused across retries of the same checkout (until it succeeds or the
  // cart changes), so re-pressing "Confirmar Pedido" after a failed attempt
  // whose insert actually landed can't create a duplicate order.
  const pendingOrderIdRef = useRef<string | null>(null);
  useEffect(() => {
    pendingOrderIdRef.current = null;
  }, [cart]);

  // Create real orders & update metrics dynamically!
  // Resolves only once the order row is actually saved in the restaurant's
  // account (public menu) — the caller must not show the "send via WhatsApp"
  // screen before that, or a customer can message the store an order that
  // never reaches the dashboard/printer (2026-11-01 bug: the old fire-and-
  // forget insert was lost whenever the phone suspended the tab on switching
  // to WhatsApp, and the 4-digit random id collided with other orders).
  const createOrder = async (
    customer: { name: string; phone: string; address?: string; email?: string },
    deliveryMethod: DeliveryMethod,
    paymentMethod: PaymentMethod,
    cashChangeInfo?: { needsChange?: boolean; changeAmount?: string }
  ): Promise<Order> => {
    const { deliveryFee, discountAmount, total } = computeCartTotals(
      cart,
      deliveryMethod === 'delivery' ? visualConfig.deliveryFee : 0,
      appliedCoupon
    );
    // orders.id is a GLOBAL primary key (every restaurant shares it), so the
    // old `LUV-<4 random digits>` (9000 values) collided more and more often
    // as orders accumulated — the insert then failed forever.
    const orderId = pendingOrderIdRef.current
      ?? `LUV-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    pendingOrderIdRef.current = orderId;
    // Driven by the restaurant's own Configuração de Prêmios (points per
    // R$10 spent) — no points at all if the loyalty program is switched off.
    // This is only a checkout-time snapshot for the order's own record —
    // creditOrderLoyalty recomputes from the CURRENT config when the order
    // is actually delivered, since that's the one moment points are earned.
    const loyaltyConfig = visualConfig.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG;
    const pointsEarned = calculatePointsEarned(total, loyaltyConfig);

    const newOrder: Order = {
      id: orderId,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerEmail: customer.email,
      customerAddress: customer.address,
      items: [...cart],
      status: 'preparing',
      paymentMethod,
      deliveryMethod,
      deliveryFee,
      discountAmount,
      total,
      createdAt: new Date().toISOString(),
      pointsEarned,
      couponCode: appliedCoupon?.code,
      needsChange: cashChangeInfo?.needsChange,
      changeAmount: cashChangeInfo?.changeAmount
    };

    if (publicMenuOwnerId) {
      // Embedded base64 product photos made each item ~80KB — a big upload
      // on a weak mobile connection. Order screens/receipts never show them.
      const rowOrder: Order = {
        ...newOrder,
        items: newOrder.items.map(item =>
          item.product.imageUrl?.startsWith('data:') ? { ...item, product: { ...item.product, imageUrl: '' } } : item
        )
      };
      let lastError: unknown = null;
      let saved = false;
      for (let attempt = 0; attempt < 4 && !saved; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 1500 * attempt));
        try {
          await insertPublicOrder(publicMenuOwnerId, rowOrder);
          saved = true;
        } catch (err) {
          lastError = err;
          console.error(`Order insert attempt ${attempt + 1} failed:`, err);
        }
      }
      if (!saved) throw lastError ?? new Error('Failed to save order');
    }
    pendingOrderIdRef.current = null;

    // Update products sales counts
    setProducts(prev => {
      return prev.map(p => {
        const item = cart.find(cartItem => cartItem.product.id === p.id);
        if (item) {
          return { ...p, salesCount: p.salesCount + item.quantity };
        }
        return p;
      });
    });

    // Update orders list (local state, e.g. for the confirmation screen)
    setOrders(prev => [newOrder, ...prev]);

    // Save the order — and its side effects (sales count, loyalty points) —
    // to the restaurant's own Supabase account. One-shot calls, not the
    // admin-side syncOrders/syncProducts/syncCustomers resyncs, since this
    // customer's local state only ever holds their own order, never the
    // restaurant's full history.
    if (publicMenuOwnerId) {
      cart.forEach(item => {
        retryUntilSuccess(() => incrementProductSales(publicMenuOwnerId, item.product.id, item.quantity));
      });
      retryUntilSuccess(() => recordCustomerOrder(publicMenuOwnerId, customer, pointsEarned));
      // Assigns the restaurant's next sequential number to this order. The
      // RPC raises until the row above has actually landed, so retrying
      // here naturally waits its turn instead of racing it.
      retryUntilSuccess(() => assignOrderNumber(publicMenuOwnerId, orderId));
    }

    // Register/update the customer's contact profile. Loyalty points and the
    // order count are earned only once the order is actually completed (see
    // updateOrderStatus's 'delivered' handling) — not just placed — so they
    // aren't touched here.
    setCustomers(prev => {
      const existing = prev.find(c => c.phone === customer.phone);
      if (existing) {
        return prev.map(c =>
          c.phone === customer.phone
            ? { ...c, name: customer.name, email: customer.email || c.email, address: customer.address || c.address }
            : c
        );
      } else {
        const newCust: CustomerInfo = {
          id: newCustomerId(),
          name: customer.name,
          phone: customer.phone,
          email: customer.email || `${customer.name.toLowerCase().replace(/\s+/g, '')}@exemplo.com`,
          address: customer.address || "",
          loyaltyPoints: 0,
          orderCount: 0,
          lastOrderDate: ""
        };
        return [...prev, newCust];
      }
    });

    // Dynamically update Sales Analytics!
    setAnalytics(prev => {
      const daily = prev.dailyRevenue + total;
      const totalOrd = prev.totalOrders + 1;
      const ticketAvg = (prev.dailyRevenue + prev.weeklyRevenue + daily) / (totalOrd + 5); // Simulated average

      // Add to charts
      const lastHist = prev.revenueHistory[prev.revenueHistory.length - 1];
      const updatedRevenueHistory = prev.revenueHistory.map((h, i) => {
        if (i === prev.revenueHistory.length - 1) {
          return { ...h, amount: Math.round(h.amount + total) };
        }
        return h;
      });

      const updatedOrdersHistory = prev.ordersHistory.map((o, i) => {
        if (i === prev.ordersHistory.length - 1) {
          return { ...o, count: o.count + 1 };
        }
        return o;
      });

      return {
        ...prev,
        dailyRevenue: Math.round(daily * 100) / 100,
        weeklyRevenue: Math.round((prev.weeklyRevenue + total) * 100) / 100,
        monthlyRevenue: Math.round((prev.monthlyRevenue + total) * 100) / 100,
        totalOrders: totalOrd,
        ticketAverage: Math.round(ticketAvg * 100) / 100,
        revenueHistory: updatedRevenueHistory,
        ordersHistory: updatedOrdersHistory
      };
    });

    clearCart();
    return newOrder;
  };

  // ==================== REAL SERVER-SIDE AI ACTIONS ====================

  const generateAIDescription = async (productName: string, category: string, ingredients: string[]) => {
    try {
      const response = await fetch(`${API_BASE}/api/gemini/generate-description`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productName, category, ingredients })
      });
      if (!response.ok) throw new Error("Erro na requisição da descrição por IA");
      return await response.json();
    } catch (error) {
      console.error("Erro generateAIDescription client-side:", error);
      // Fail-proof fallback on client
      return {
        description: `Delicioso ${productName} da nossa seção de ${category}. Produzido com técnicas exclusivas e ingredientes premium selecionados por nosso chef, incluindo ${ingredients.length > 0 ? ingredients.join(', ') : 'nossos temperos caseiros'}. Prato ideal para quem busca requinte e satisfação total.`,
        copy: `📣 Hora de se deliciar! O nosso maravilhoso ${productName} já está fazendo sucesso e você não pode ficar de fora. Faça seu pedido com apenas alguns cliques! 🍔✨`,
        keywords: [productName.toLowerCase(), category.toLowerCase(), "delicia", "sushi", "premium"]
      };
    }
  };

  const suggestAICombos = async () => {
    // Days the restaurant marked as open in Personalização (VisualCustomizer's
    // "Dias de Funcionamento" picker) — sent along so the AI never suggests
    // promo hours/days the establishment doesn't actually work.
    const operatingDaysList = visualConfig.operatingDaysList;
    // Personalização settings the suggestions must respect: open days/hours
    // only, and no "offer free delivery" when the delivery fee is already R$ 0.
    const storeSettings = {
      operatingDaysList,
      openingTime: visualConfig.openingTime,
      closingTime: visualConfig.closingTime,
      deliveryFee: visualConfig.deliveryFee
    };
    // The static GitHub Pages build has no backend (no VITE_API_BASE_URL), so
    // the request could only fail — skip it instead of waiting on it.
    if (import.meta.env.PROD && !API_BASE) {
      return buildFallbackPromoReport(products, storeSettings);
    }
    try {
      const response = await fetch(`${API_BASE}/api/gemini/suggest-promotions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The server only reads product names. Sending whole products meant
        // uploading every base64 photo (~3MB for a 56-product menu) per click.
        body: JSON.stringify({ products: products.map(p => ({ name: p.name })), operatingDays: operatingDaysList, storeSettings })
      });
      if (!response.ok) throw new Error("Erro ao sugerir promoções por IA");
      return await response.json();
    } catch (error) {
      console.error("Erro suggestAICombos client-side:", error);
      // Fail-proof fallback (this is what actually runs on the static GitHub
      // Pages deploy, since there's no server behind /api there): reshuffles
      // the account's own products and randomizes the copy/discount on every
      // call, so clicking "Criar Novas Promoções" again produces a new
      // promotion instead of repeating the same fixed combo — while only
      // ever referencing products that actually exist in the cardápio, and
      // only ever suggesting days the restaurant is actually open.
      return buildFallbackPromoReport(products, storeSettings);
    }
  };

  const analyzeAISales = async () => {
    // Same rule as the dashboard: the demo dataset keeps its mock figures,
    // every real account is analyzed strictly off its own real orders — never
    // the separately-persisted analytics snapshot, which can go stale.
    let topProducts: { name: string; sales: number }[];
    let lowPerformingProducts: { name: string; sales: number }[];
    let salesSummary: { daily: number; weekly: number; monthly: number; totalOrders: number; ticketAverage: number };

    if (isDemoMode) {
      const sorted = [...products].sort((a, b) => b.salesCount - a.salesCount);
      topProducts = sorted.slice(0, 2).map(p => ({ name: p.name, sales: p.salesCount }));
      lowPerformingProducts = sorted.slice(-2).map(p => ({ name: p.name, sales: p.salesCount }));
      salesSummary = {
        daily: analytics.dailyRevenue,
        weekly: analytics.weeklyRevenue,
        monthly: analytics.monthlyRevenue,
        totalOrders: analytics.totalOrders,
        ticketAverage: analytics.ticketAverage
      };
    } else {
      const unitsSoldByProductId = computeRealUnitsSoldByProductId(orders);
      const sorted = [...products].sort((a, b) => (unitsSoldByProductId[b.id] || 0) - (unitsSoldByProductId[a.id] || 0));
      topProducts = sorted.slice(0, 2).map(p => ({ name: p.name, sales: unitsSoldByProductId[p.id] || 0 }));
      lowPerformingProducts = sorted.slice(-2).map(p => ({ name: p.name, sales: unitsSoldByProductId[p.id] || 0 }));
      const real = computeRealSalesSummary(orders);
      salesSummary = {
        daily: real.dailyRevenue,
        weekly: real.weeklyRevenue,
        monthly: real.monthlyRevenue,
        totalOrders: real.totalOrders,
        ticketAverage: real.ticketAverage
      };
    }

    try {
      const response = await fetch(`${API_BASE}/api/gemini/analyze-sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ salesSummary, topProducts, lowPerformingProducts })
      });
      if (!response.ok) throw new Error("Erro ao analisar vendas por IA");
      return await response.json();
    } catch (error) {
      console.error("Erro analyzeAISales client-side:", error);
      return {
        lowPerformingAnalysis: "Alguns acompanhamentos e bebidas menos tradicionais têm baixa penetração de mercado. Oferecer degustações virtuais, cupons de desconto focados, ou fotos de altíssima definição ajudam a aumentar a conversão.",
        championsAnalysis: "Seus hambúrgueres tinto e batatas rústicas lideram com folga. Eles representam o carro-chefe da marca e devem sempre receber destaque no banner inicial do cardápio público.",
        opportunities: [
          "Criar combos casados de alta margem acoplando bebidas gourmet.",
          "Configurar cupons dinâmicos exclusivos para quem abandonou o carrinho.",
          "Ativar promoções relâmpago nas terças-feiras utilizando a inteligência de envio WhatsApp."
        ],
        forecastSummary: "Projeção de crescimento linear de 15% nas receitas semanais caso as recomendações de upsell na sacola de compras sejam implementadas."
      };
    }
  };

  // ==================== MANAGEMENT FUNCTIONS ====================

  const addProduct = (newProd: Omit<Product, 'id' | 'salesCount'>) => {
    const prod: Product = {
      ...newProd,
      // Timestamp-based so it can't collide with an existing product's id
      // (a collision would make the save upsert over that other product).
      id: `prod-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      salesCount: 0,
      salesSuccessRate: 'medium'
    };
    setProducts(prev => [...prev, prod]);
  };

  const updateProduct = (updatedProd: Product) => {
    setProducts(prev => prev.map(p => p.id === updatedProd.id ? updatedProd : p));
  };

  // Moves the product to the Lixeira. Leaving `products` is what makes the
  // products sync send its DELETE, which the database turns into a trash
  // mark (deleted_at) rather than a real deletion.
  const deleteProduct = (id: string) => {
    const prod = products.find(p => p.id === id);
    if (!prod) return;
    setProducts(prev => prev.filter(p => p.id !== id));
    setTrashedProducts(prev => [{ ...prod, deletedAt: new Date().toISOString() }, ...prev.filter(p => p.id !== id)]);
  };

  // Back into `products` with deletedAt cleared: the sync sees an id it
  // hasn't saved as active and upserts it with deleted_at = null.
  const restoreProduct = (id: string) => {
    const prod = trashedProducts.find(p => p.id === id);
    if (!prod) return;
    const { deletedAt: _deletedAt, ...restored } = prod;
    setTrashedProducts(prev => prev.filter(p => p.id !== id));
    setProducts(prev => (prev.some(p => p.id === id) ? prev : [...prev, restored]));
  };

  // Permanently deletes a trashed product. Queued behind any pending
  // products save so the trash mark has landed before this real DELETE runs.
  const purgeProduct = (id: string) => {
    setTrashedProducts(prev => prev.filter(p => p.id !== id));
    if (!userId || isDemoMode || publicMenuSlug) return;
    retryUntilSuccess(() => {
      const run = productsSyncQueueRef.current.then(() => purgeTrashedProduct(userId, id));
      productsSyncQueueRef.current = run.catch(() => {});
      return run;
    });
  };

  // Reorders a product one slot up/down among the other products sharing
  // `categoryId`, then normalizes categoryDisplayOrder[categoryId] to
  // sequential values (0..n-1) for every product in that category so future
  // moves have a clean, gap-free ordering to work from. Only that one
  // category's entry in the map is touched, so a product's position in any
  // other category it also belongs to is untouched.
  const reorderProductInCategory = (productId: string, direction: -1 | 1, categoryId: string) => {
    setProducts(prev => {
      const inCategory = prev.filter(p => p.categoryIds.includes(categoryId));
      const sorted = [...inCategory].sort((a, b) => {
        const orderA = a.categoryDisplayOrder?.[categoryId] ?? Number.MAX_SAFE_INTEGER;
        const orderB = b.categoryDisplayOrder?.[categoryId] ?? Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;
        return prev.indexOf(a) - prev.indexOf(b);
      });
      const index = sorted.findIndex(p => p.id === productId);
      const targetIndex = index + direction;
      if (index === -1 || targetIndex < 0 || targetIndex >= sorted.length) return prev;
      [sorted[index], sorted[targetIndex]] = [sorted[targetIndex], sorted[index]];
      const orderById = new Map(sorted.map((p, i) => [p.id, i]));
      return prev.map(p => orderById.has(p.id)
        ? { ...p, categoryDisplayOrder: { ...(p.categoryDisplayOrder || {}), [categoryId]: orderById.get(p.id)! } }
        : p);
    });
  };

  // Loyalty is earned only once an order is actually completed ('delivered'),
  // not merely placed — see updateOrderStatus below, the only place that
  // calls this on the received/preparing/dispatched -> delivered edge.
  // Points are (re)computed here from the CURRENT Regras do Clube Fidelidade
  // instead of trusting order.pointsEarned's checkout-time snapshot, so a
  // rate the restaurant changes after the order was placed still applies —
  // the order's own record is updated to match so a later reversal (see
  // reverseOrderLoyalty) claws back exactly what was credited here.
  //
  // Local state updates immediately (optimistic, and the only path at all
  // in demo mode). For a real account, the authoritative mutation is the
  // atomic credit_order_loyalty RPC — a single-row DB update, not a
  // recompute-then-resync-the-whole-customers-table — so two admin sessions
  // crediting different orders at once can never overwrite each other's
  // points. idempotencyKey is generated once per call and reused by every
  // retry of THIS crediting event, so a retried network call can never
  // double-credit; a genuinely new delivery of the same order later in its
  // life (delivered -> reverted -> delivered again) still earns again.
  const creditOrderLoyalty = (order: Order) => {
    const loyaltyConfig = visualConfig.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG;
    const pointsToCredit = calculatePointsEarned(order.total, loyaltyConfig);
    const idempotencyKey = `${order.id}:earn:${Date.now()}`;

    setCustomers(prev => {
      const existing = prev.find(c => c.phone === order.customerPhone);
      if (existing) {
        return prev.map(c =>
          c.phone === order.customerPhone
            ? {
                ...c,
                loyaltyPoints: c.loyaltyPoints + pointsToCredit,
                orderCount: c.orderCount + 1,
                lastOrderDate: new Date().toISOString().split('T')[0]
              }
            : c
        );
      }
      const newCust: CustomerInfo = {
        id: newCustomerId(),
        name: order.customerName,
        phone: order.customerPhone,
        email: order.customerEmail || `${order.customerName.toLowerCase().replace(/\s+/g, '')}@exemplo.com`,
        address: order.customerAddress || "",
        loyaltyPoints: pointsToCredit,
        orderCount: 1,
        lastOrderDate: new Date().toISOString().split('T')[0]
      };
      return [...prev, newCust];
    });

    setOrders(prev => prev.map(o => o.id === order.id ? { ...o, pointsEarned: pointsToCredit } : o));

    if (userId && !isDemoMode) {
      retryUntilSuccess(() =>
        creditOrderLoyaltyRpc(userId, order.id, order.customerName, order.customerPhone, pointsToCredit, idempotencyKey)
          .then(authoritativeBalance => {
            setCustomers(prev => prev.map(c => c.phone === order.customerPhone ? { ...c, loyaltyPoints: authoritativeBalance } : c));
          })
      );
    }
  };

  // The inverse of creditOrderLoyalty — claws back what a delivered order
  // earned, for when it's cancelled/deleted or reverted to an earlier stage.
  // Same optimistic-local + atomic-RPC-reconciles-the-real-balance shape.
  const reverseOrderLoyalty = (order: Order) => {
    const idempotencyKey = `${order.id}:reversal:${Date.now()}`;

    setCustomers(prev => prev.map(c =>
      c.phone === order.customerPhone
        ? { ...c, loyaltyPoints: Math.max(0, c.loyaltyPoints - order.pointsEarned), orderCount: Math.max(0, c.orderCount - 1) }
        : c
    ));

    if (userId && !isDemoMode) {
      retryUntilSuccess(() =>
        reverseOrderLoyaltyRpc(userId, order.id, order.customerPhone, order.pointsEarned, idempotencyKey)
          .then(authoritativeBalance => {
            setCustomers(prev => prev.map(c => c.phone === order.customerPhone ? { ...c, loyaltyPoints: authoritativeBalance } : c));
          })
      );
    }
  };

  // Módulo Financeiro: which Receita category an order's own deliveryMethod
  // maps to (types.ts: 'delivery' | 'pickup' | 'dine_in').
  const revenueCategoryForOrder = (order: Order): 'delivery' | 'balcao' | 'salao' =>
    order.deliveryMethod === 'delivery' ? 'delivery' : order.deliveryMethod === 'dine_in' ? 'salao' : 'balcao';

  // Mirrors a just-delivered order into the Receitas ledger — the one moment
  // a Receita is generated automatically (see updateOrderStatus below,
  // alongside creditOrderLoyalty; same reasoning: no payment gateway is
  // integrated, so "pago" means the money was actually collected on
  // delivery/pickup, not merely that the order was placed). Demo mode never
  // touches Supabase, same rule as every other real-account-only mutation
  // here. The RPC itself is idempotent (upsert keyed on order_id), so a
  // retried call — or two admin tabs marking the same order delivered at
  // once — can never create a duplicate revenue.
  const syncOrderRevenue = (order: Order) => {
    if (!userId || isDemoMode) return;
    retryUntilSuccess(() =>
      syncOrderRevenueRpc(
        userId,
        order.id,
        `Pedido #${order.orderNumber ?? order.id}`,
        revenueCategoryForOrder(order),
        order.total,
        order.paymentMethod,
        orderLocalDate(order)
      ).then(() => {})
    );
  };

  // The inverse — removes the automatic revenue when an order that had
  // reached 'delivered' is cancelled or reverted to an earlier stage. Never
  // touches a revenue the owner has manually adopted (is_manual_override).
  const removeOrderRevenue = (order: Order) => {
    if (!userId || isDemoMode) return;
    retryUntilSuccess(() => removeOrderRevenueRpc(userId, order.id));
  };

  // Redeems the currently configured reward for one customer — spends
  // exactly pointsNeededForReward, never the whole balance, so points
  // earned beyond the goal carry over toward the next one. For a real
  // account this is one atomic, conditional DB update (only succeeds if the
  // balance still covers the cost at the moment it runs), so two redeem
  // clicks — or two staff members redeeming at once — can't over-redeem a
  // balance that only covers one. Returns success/message so the UI can
  // show exactly what happened, the same shape as applyCouponCode.
  const redeemReward = async (customerPhone: string): Promise<{ success: boolean; message: string }> => {
    const loyaltyConfig = visualConfig.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG;
    const customer = customers.find(c => c.phone === customerPhone);
    if (!customer) return { success: false, message: 'Cliente não encontrado.' };
    // Balance comes from delivered orders only (see computeLoyaltyByPhone),
    // never the stored customers.loyalty_points, which may hold stale points.
    const currentPoints = loyaltyByPhone[customerPhone]?.points ?? 0;
    if (!hasUnlockedReward(currentPoints, loyaltyConfig)) {
      return { success: false, message: 'Este cliente ainda não atingiu a meta de pontos.' };
    }
    const markRedeemed = () => setRedeemedByPhone(prev => {
      const next = safeMap(prev);
      next[customerPhone] = (next[customerPhone] ?? 0) + loyaltyConfig.pointsNeededForReward;
      return next;
    });

    const rewardProduct = loyaltyConfig.rewardType === 'product'
      ? products.find(p => p.id === loyaltyConfig.rewardProductId)
      : undefined;
    const rewardLabel = loyaltyConfig.rewardType === 'fixed'
      ? `R$ ${loyaltyConfig.rewardValue.toFixed(2)} de desconto`
      : loyaltyConfig.rewardType === 'percentage'
      ? `${loyaltyConfig.rewardValue}% de desconto`
      : `Produto grátis: ${rewardProduct?.name ?? 'produto removido'}`;
    const rewardValue = loyaltyConfig.rewardType === 'product' ? (rewardProduct?.price ?? 0) : loyaltyConfig.rewardValue;

    if (!userId || isDemoMode) {
      const newBalance = pointsAfterRedemption(customer.loyaltyPoints, loyaltyConfig);
      setCustomers(prev => prev.map(c => c.phone === customerPhone ? { ...c, loyaltyPoints: newBalance } : c));
      markRedeemed();
      return { success: true, message: `Prêmio resgatado: ${rewardLabel}.` };
    }

    const idempotencyKey = `redeem:${customerPhone}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    try {
      const newBalance = await redeemLoyaltyRewardRpc(
        userId, customerPhone, loyaltyConfig.pointsNeededForReward, rewardLabel,
        rewardValue, loyaltyConfig.rewardType, idempotencyKey
      );
      setCustomers(prev => prev.map(c => c.phone === customerPhone ? { ...c, loyaltyPoints: newBalance } : c));
      markRedeemed();
      return { success: true, message: `Prêmio resgatado: ${rewardLabel}.` };
    } catch (err: any) {
      if (err?.message === 'insufficient_points') {
        return { success: false, message: 'Saldo insuficiente no momento do resgate — os pontos podem já ter sido usados.' };
      }
      return { success: false, message: 'Não foi possível resgatar agora. Tente novamente em alguns instantes.' };
    }
  };

  // Every points movement for one customer (earned, reversed, redeemed) —
  // read on demand (opening the history panel), not kept in memory for
  // every customer at once. Demo mode has no server-side ledger to read.
  const fetchCustomerLoyaltyHistory = async (customerPhone: string): Promise<LoyaltyHistoryItem[]> => {
    const redemptions = userId && !isDemoMode ? await fetchLoyaltyRedemptions(userId, customerPhone) : [];
    return buildLoyaltyHistory(orders, customerPhone, redemptions, formatOrderCode);
  };

  // Reverses everything an order added when it was placed — it must count
  // nowhere (dashboard, financials, loyalty, sales) once it's gone, same as
  // if it had never happened. Shared by cancelling and deleting so neither
  // path can leave stale numbers behind.
  const reverseOrderMetrics = (order: Order) => {
    setProducts(prev => prev.map(p => {
      const item = order.items.find(i => i.product.id === p.id);
      return item ? { ...p, salesCount: Math.max(0, p.salesCount - item.quantity) } : p;
    }));

    // Loyalty/Receita were only ever credited once the order reached 'delivered'.
    if (order.status === 'delivered') {
      reverseOrderLoyalty(order);
      removeOrderRevenue(order);
    }

    setAnalytics(prev => {
      const totalOrd = Math.max(0, prev.totalOrders - 1);
      const daily = Math.max(0, prev.dailyRevenue - order.total);
      const weekly = Math.max(0, prev.weeklyRevenue - order.total);
      const monthly = Math.max(0, prev.monthlyRevenue - order.total);
      return {
        ...prev,
        dailyRevenue: Math.round(daily * 100) / 100,
        weeklyRevenue: Math.round(weekly * 100) / 100,
        monthlyRevenue: Math.round(monthly * 100) / 100,
        totalOrders: totalOrd,
        ticketAverage: totalOrd > 0 ? Math.round((daily / totalOrd) * 100) / 100 : 0
      };
    });
  };

  const updateOrderStatus = (orderId: string, status: OrderStatus) => {
    const order = orders.find(o => o.id === orderId);

    if (order && status !== order.status) {
      if (status === 'cancelled') {
        // Reverses products/analytics/loyalty/receita together (loyalty and
        // receita only if the order had actually reached 'delivered').
        reverseOrderMetrics(order);
      } else if (status === 'delivered') {
        // The order just completed — this is the one moment loyalty is
        // earned and a Receita is generated (see syncOrderRevenue above).
        creditOrderLoyalty(order);
        syncOrderRevenue(order);
      } else if (order.status === 'delivered') {
        // Reverted from 'delivered' back to an earlier stage — claw back the
        // loyalty it had earned and remove the automatic Receita.
        reverseOrderLoyalty(order);
        removeOrderRevenue(order);
      }

      // "Confirmado" — staff just accepted a pending order. Side effect only
      // (matches the pattern already established above for loyalty/receita);
      // does not change the status transition itself. Confirming can happen
      // within seconds of the order arriving, so its orderNumber may not be
      // assigned yet — ensureOrderNumber waits for it instead of printing
      // whatever stale code is already in local state.
      if (status === 'preparing' && order.status === 'received') {
        ensureOrderNumber(order).then(withNumber => {
          handleOrderConfirmedForPrinting({ ...withNumber, status }, formatOrderCode(withNumber), visualConfigRef.current.printingConfig, visualConfigRef.current.logoUrl, visualConfigRef.current.establishmentName);
        });
      }
    }

    // Only delivered orders can sit in the archive — any other status pulls
    // the order back out so it can't vanish from every Pedidos tab.
    setOrders(prev => prev.map(o =>
      o.id === orderId ? { ...o, status, archivedAt: status === 'delivered' ? o.archivedAt : undefined } : o
    ));
  };

  // Deleting an order not already cancelled must reverse its metrics first —
  // a cancelled order was already reversed when it was cancelled, so doing
  // it again here would double-subtract. The Supabase row is deleted
  // directly here (not left to the syncOrders effect, which only ever
  // upserts) — the DB policy only allows it for the owner's own cancelled
  // orders anyway, see 20260824120000_allow_delete_cancelled_orders.sql.
  const deleteOrder = (orderId: string) => {
    const order = orders.find(o => o.id === orderId);
    if (order && order.status !== 'cancelled') {
      reverseOrderMetrics(order);
    }
    setOrders(prev => prev.filter(o => o.id !== orderId));
    if (userId && !isDemoMode) {
      retryUntilSuccess(() => deleteOrderRow(orderId));
    }
  };

  // Admin edit ("Editar Pedido"). Only the content changes — status,
  // createdAt, orderNumber and archivedAt are never touched here. Archived
  // orders are frozen history and can't be edited at all (nor can cancelled
  // ones, whose metrics were already reversed). Side effects are re-applied
  // so every number stays consistent with the edited order:
  //  - product salesCount moves by the per-product quantity difference;
  //  - a delivered order has its loyalty reversed and re-credited (new total
  //    and/or new phone) and its automatic Receita re-synced (idempotent
  //    upsert keyed on order_id).
  const updateOrder = (orderId: string, changes: Partial<Order>): boolean => {
    if (publicMenuSlug) return false;
    const order = orders.find(o => o.id === orderId);
    if (!order || order.archivedAt || order.status === 'cancelled') return false;

    const { id: _id, status: _status, createdAt: _createdAt, orderNumber: _num, archivedAt: _arch, pointsEarned: _pts, ...allowed } = changes;
    const updated: Order = { ...order, ...allowed };

    const qtyByProduct = (o: Order) => {
      const map = new Map<string, number>();
      o.items.forEach(i => map.set(i.product.id, (map.get(i.product.id) ?? 0) + (Number(i.quantity) || 0)));
      return map;
    };
    const before = qtyByProduct(order);
    const after = qtyByProduct(updated);
    const deltas = new Map<string, number>();
    new Set([...before.keys(), ...after.keys()]).forEach(id => {
      const d = (after.get(id) ?? 0) - (before.get(id) ?? 0);
      if (d !== 0) deltas.set(id, d);
    });
    if (deltas.size > 0) {
      setProducts(prev => prev.map(p => deltas.has(p.id) ? { ...p, salesCount: Math.max(0, p.salesCount + deltas.get(p.id)!) } : p));
    }

    // Not yet delivered: keep the points preview in step with the new total
    // (the real credit is recomputed on delivery anyway).
    const extra: Partial<Order> = order.status === 'delivered'
      ? {}
      : { pointsEarned: calculatePointsEarned(updated.total, visualConfig.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG) };
    setOrders(prev => prev.map(o => (o.id === orderId ? { ...o, ...allowed, ...extra } : o)));

    // Clientes: the customer record follows the edited name/phone/address
    // (same register-or-update as checkout). Runs before the loyalty
    // re-credit below so a new phone gets one record, not a duplicate.
    if (updated.customerPhone && (updated.customerPhone !== order.customerPhone || updated.customerName !== order.customerName || updated.customerAddress !== order.customerAddress)) {
      setCustomers(prev => {
        const existing = prev.find(c => c.phone === updated.customerPhone);
        if (existing) {
          return prev.map(c => c.phone === updated.customerPhone
            ? { ...c, name: updated.customerName, address: updated.customerAddress || c.address }
            : c);
        }
        const newCust: CustomerInfo = {
          id: newCustomerId(),
          name: updated.customerName,
          phone: updated.customerPhone,
          email: updated.customerEmail || `${updated.customerName.toLowerCase().replace(/\s+/g, '')}@exemplo.com`,
          address: updated.customerAddress || '',
          loyaltyPoints: 0,
          orderCount: 0,
          lastOrderDate: ''
        };
        return [...prev, newCust];
      });
    }

    if (order.status === 'delivered') {
      if (updated.total !== order.total || updated.customerPhone !== order.customerPhone) {
        reverseOrderLoyalty(order);
        creditOrderLoyalty(updated);
      }
      if (updated.total !== order.total || updated.paymentMethod !== order.paymentMethod || updated.deliveryMethod !== order.deliveryMethod) {
        syncOrderRevenue(updated);
      }
    }
    return true;
  };

  const archiveOrders = (orderIds: string[]) => {
    const ids = new Set(orderIds);
    const now = new Date().toISOString();
    setOrders(prev => prev.map(o =>
      ids.has(o.id) && o.status === 'delivered' && !o.archivedAt ? { ...o, archivedAt: now } : o
    ));
  };

  const unarchiveOrder = (orderId: string) => {
    setOrders(prev => prev.map(o => (o.id === orderId ? { ...o, archivedAt: undefined } : o)));
  };

  const addCoupon = (newCoupon: Coupon) => {
    // Recreating a just-deleted code: it's back on screen, so it must not be
    // deleted by the pending removal (diffForSync also guards this).
    couponsSyncRef.current.pendingRemoved.delete(newCoupon.code);
    setCoupons(prev => [newCoupon, ...prev]);
  };

  // The only way a coupon is deleted in Supabase: the key is recorded here
  // and the coupons save deletes exactly it (user_id + code).
  const deleteCoupon = (code: string) => {
    couponsSyncRef.current.pendingRemoved.add(code);
    setCoupons(prev => prev.filter(c => c.code !== code));
  };

  const addCategory = (newCat: Omit<Category, 'id'>): Category => {
    const cat: Category = {
      ...newCat,
      id: `cat-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`
    };
    setCategories(prev => [...prev, cat]);
    return cat;
  };

  const updateCategory = (updatedCat: Category) => {
    setCategories(prev => prev.map(c => c.id === updatedCat.id ? updatedCat : c));
  };

  const deleteCategory = (id: string) => {
    // Recorded so the categories save deletes exactly this id (see
    // categoriesSyncRef); nothing else is ever deleted from there.
    categoriesSyncRef.current.pendingRemoved.add(id);
    setCategories(prev => prev.filter(c => c.id !== id));
  };

  // Real Asaas billing actions. renewPlan sends the card from the on-site
  // payment form to the asaas-subscribe-card Edge Function, which creates the
  // subscription and updates profiles before answering — so re-reading the
  // status right after unlocks the dashboard at once. cancelPlan cancels right
  // away and re-reads the status (access lasts until the paid period ends).
  const reloadSubscriptionStatus = async () => {
    if (!userId) return;
    applyBilling(await fetchSubscriptionStatus(userId));
  };
  const cancelPlan = async () => {
    await cancelSubscription();
    await reloadSubscriptionStatus();
  };
  const renewPlan = async (card: CardPaymentInput) => {
    const result = await subscribeWithCard(card);
    await reloadSubscriptionStatus();
    return result;
  };

  // Enters the admin dashboard for an already-authenticated Supabase user.
  // Workspace data isn't reset here — it's loaded automatically by the
  // account-scoped effect above, keyed to this specific account's id, so it
  // shows that account's own saved data (or a blank slate if it has none).
  // Coming from the Demonstração, that load is forced: the account may be the
  // same as before, and what's in local state is the sample data.
  const enterAdminDashboard = () => {
    if (demoDataInStateRef.current) {
      setWorkspaceReady(false);
      setAccountReload(n => n + 1);
    }
    setIsDemoMode(false);
    setIsAdmin(true);
    setLoggedIn(true);
    setCurrentView('dashboard');
  };

  // The mock orders' createdAt values are frozen at a fixed past date, so a
  // period filter (last 7 days, current month) compared against the real
  // "now" would always find zero of them. Spreading them evenly across the
  // last 30 days (oldest mock order ~30 days ago, newest right at "now")
  // instead of shifting them all by the same offset means the semanal,
  // mensal and personalizado (last 30 days, see its default range below)
  // tabs each cover a different slice of them and actually show different
  // totals — a flat shift left every order within the same single day, so
  // every tab summed the exact same orders and Total de Pedidos never
  // changed between them.
  const rebaseDemoOrders = (): Order[] => {
    const sorted = [...INITIAL_ORDERS].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const now = new Date();
    const spanDays = 29; // oldest order lands 29 days ago, newest lands today
    return sorted.map((o, idx) => {
      const daysAgo = sorted.length > 1
        ? Math.round(spanDays * (1 - idx / (sorted.length - 1)))
        : 0;
      const original = new Date(o.createdAt);
      const rebased = new Date(now);
      rebased.setDate(now.getDate() - daysAgo);
      rebased.setHours(original.getHours(), original.getMinutes(), original.getSeconds(), 0);
      return { ...o, createdAt: rebased.toISOString() };
    });
  };

  // Shows the built-in mock dataset in the admin dashboard for prospects
  // trying the product from the landing page. Forces the demo dataset into
  // local state and flags isDemoMode so the sync effects above never read
  // from or write to a real account — even if one happens to already be
  // signed in on this browser (e.g. the owner testing their own account).
  const enterDemoMode = () => {
    // Demo data must never be saved over (or delete from) a real account,
    // even if one is signed in and the dashboard is later re-entered without
    // a reload: the gate closes here, before any sample data reaches local
    // state, and only a real account load reopens it (tarefa 008). Any load
    // still running is discarded, so it can't land on top of the demo either.
    closeGate(syncGateRef.current);
    demoDataInStateRef.current = true;
    resetTableSyncs(null);
    syncedProductsRef.current = new Map();
    syncedOrdersRef.current = new Map();
    setRedeemedByPhone({});
    setWorkspaceReady(true);
    setIsDemoMode(true);
    setVisualConfig(INITIAL_VISUAL_CONFIG);
    setCategories(INITIAL_CATEGORIES);
    setProducts(INITIAL_PRODUCTS);
    setTrashedProducts([]);
    setOrders(rebaseDemoOrders());
    setCoupons(INITIAL_COUPONS);
    setCustomers(INITIAL_CUSTOMERS);
    setAnalytics(INITIAL_ANALYTICS);
    setCart([]);
    setAppliedCoupon(null);
    setIsAdmin(true);
    setLoggedIn(true);
    setCurrentView('dashboard');
  };

  return (
    <AppContext.Provider value={{
      visualConfig,
      setVisualConfig,
      categories,
      setCategories,
      products,
      setProducts,
      orders,
      setOrders,
      coupons,
      setCoupons,
      customers,
      setCustomers,
      analytics,
      setAnalytics,
      currentView,
      setCurrentView,
      isAdmin,
      setIsAdmin,
      loggedIn,
      setLoggedIn,
      authLoading,
      workspaceReady,
      publicMenuNotFound,
      publicMenuError,
      retryPublicMenu,
      currentPlan,
      setCurrentPlan,
      planStatus,
      subscriptionStatusRaw,
      subscriptionPeriodEnd,
      customPlanPrice,
      confirmingCheckout,
      cancelPlan,
      renewPlan,
      publicView,
      setPublicView,
      enterAdminDashboard,
      enterDemoMode,
      isDemoMode,
      cart,
      addToCart,
      removeFromCart,
      updateCartQuantity,
      clearCart,
      appliedCoupon,
      applyCouponCode,
      removeCoupon,
      createOrder,
      generateAIDescription,
      suggestAICombos,
      analyzeAISales,
      addProduct,
      updateProduct,
      reorderProductInCategory,
      deleteProduct,
      trashedProducts,
      restoreProduct,
      purgeProduct,
      updateOrderStatus,
      deleteOrder,
      updateOrder,
      archiveOrders,
      unarchiveOrder,
      ensureOrderNumber,
      loyaltyByPhone,
      redeemReward,
      fetchCustomerLoyaltyHistory,
      addCoupon,
      deleteCoupon,
      addCategory,
      updateCategory,
      deleteCategory
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
