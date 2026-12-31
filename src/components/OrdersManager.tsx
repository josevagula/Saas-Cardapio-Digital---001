import React, { useState, useEffect, useMemo } from 'react';
import OrderFiltersBar from './OrderFiltersBar';
import { applyOrderFilters, customerOptionsFromOrders, defaultOrderFilters, OrderFilterState, productOptionsFromOrders } from '../utils/orderFilters';
import { useApp } from '../context/AppContext';
import { Order, OrderStatus } from '../types';
import { safeNumber, formatCurrency, parseCashAmount, formatOrderCode, getUnitPrice } from '../utils/formatters';
import { computeDeliveryEstimate } from '../utils/deliveryEstimate';
import { printOrderOnPrinter, hasEverPrintedOrder, subscribeQueue, PrintJob } from '../lib/printing/printService';
import { DEFAULT_PRINTING_CONFIG } from '../data/mockData';
import MessageTemplatesModal from './MessageTemplatesModal';
import OrderEditModal from './OrderEditModal';
import OrderCardBoundary from './OrderCardBoundary';
import { safeMap } from '../utils/safeMap';
import { getMessageTemplates, fillMessageTemplate } from '../utils/messageTemplates';
import { whatsappMessageUrl } from '../utils/whatsappLink';
import {
  Check,
  Truck,
  ShoppingBag,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Phone,
  AlertCircle,
  TrendingUp,
  X,
  Ban,
  Trash2,
  Printer,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CalendarDays,
  Table2,
  Pencil
} from 'lucide-react';

// Local-time YYYY-MM-DD, so an order placed at 23:30 lands on that day and
// not on the next one (toISOString would shift it to UTC).
const localDayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const formatDayHeading = (dayKey: string) => {
  const [y, m, d] = dayKey.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const full = date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const capitalized = full.charAt(0).toUpperCase() + full.slice(1);
  if (dayKey === localDayKey(today.toISOString())) return `Hoje · ${capitalized}`;
  if (dayKey === localDayKey(yesterday.toISOString())) return `Ontem · ${capitalized}`;
  return capitalized;
};

export default function OrdersManager() {
  const { orders, updateOrderStatus, deleteOrder, archiveOrders, unarchiveOrder, visualConfig, ensureOrderNumber } = useApp();
  const [activeTab, setActiveTab] = useState<OrderStatus>('preparing');
  // 'board' = status columns, 'archived' = Pedidos Arquivados,
  // 'sheet' = Planilha (every order of a day, by arrival time).
  const [view, setView] = useState<'board' | 'archived' | 'sheet'>('board');
  const showArchived = view === 'archived';
  const showSheet = view === 'sheet';
  // null = latest day with orders, so the sheet opens on the current shift.
  const [sheetDayKey, setSheetDayKey] = useState<string | null>(null);
  const [printFeedback, setPrintFeedback] = useState<{ id: string; message: string } | null>(null);
  // Surfaces a failed print job right here in Pedidos instead of only in
  // Configurações > Impressão, which staff had no reason to check unless
  // they already suspected something was wrong — that's exactly how a
  // silently-failed auto-print used to go unnoticed for a whole order.
  const [printErrors, setPrintErrors] = useState<Record<string, string>>(() => safeMap<string>());

  useEffect(() => {
    return subscribeQueue((jobs: PrintJob[]) => {
      const latestByOrder = new Map<string, PrintJob>();
      jobs.forEach(job => {
        if (job.kind !== 'pedido' || !job.orderId) return;
        const current = latestByOrder.get(job.orderId);
        if (!current || job.updatedAt > current.updatedAt) latestByOrder.set(job.orderId, job);
      });
      const nextErrors = safeMap<string>();
      latestByOrder.forEach((job, orderId) => {
        if (job.status === 'erro') nextErrors[orderId] = job.errorMessage || 'Falha ao imprimir.';
      });
      setPrintErrors(nextErrors);
    });
  }, []);

  const handlePrintOrder = async (order: Order) => {
    const config = visualConfig.printingConfig ?? DEFAULT_PRINTING_CONFIG;
    if (config.printers.length === 0) {
      alert('Nenhuma impressora configurada. Configure em Configurações > Impressão.');
      return;
    }
    // No status filtering here — printService's queue now owns deciding
    // connectivity (waits for an in-flight reconnect, retries with backoff),
    // so a printer that's momentarily 'desconectado' still gets a real,
    // visible, reprintable job instead of being silently skipped.
    // A brand-new order clicked within seconds of arriving may not have its
    // sequential number yet (assigned by a separate RPC) — wait for it
    // instead of printing the raw internal id as a fallback code.
    const withNumber = await ensureOrderNumber(order);
    config.printers.forEach(p => printOrderOnPrinter(p.id, p.name, withNumber, formatOrderCode(withNumber), config, p.paperWidth, visualConfig.logoUrl, visualConfig.establishmentName));
    setPrintFeedback({ id: order.id, message: 'Enviado para a fila de impressão.' });
    setTimeout(() => setPrintFeedback(prev => (prev?.id === order.id ? null : prev)), 4000);
  };

  // Status message about to be sent to the customer's WhatsApp
  const [selectedOrderForWhats, setSelectedOrderForWhats] = useState<Order | null>(null);
  const [showMessagesEditor, setShowMessagesEditor] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [customWhatsText, setCustomWhatsText] = useState('');
  const whatsUrl = selectedOrderForWhats ? whatsappMessageUrl(selectedOrderForWhats.customerPhone, customWhatsText) : null;

  const tabs: { id: OrderStatus; label: string; icon: any; color: string; hoverColor: string }[] = [
    { id: 'preparing', label: 'Em Preparação', icon: TrendingUp, color: 'bg-blue-500 text-white', hoverColor: 'hover:bg-blue-600' },
    { id: 'dispatched', label: 'A Caminho', icon: Truck, color: 'bg-indigo-500 text-white', hoverColor: 'hover:bg-indigo-600' },
    { id: 'delivered', label: 'Concluídos', icon: Check, color: 'bg-[#F97316] text-white', hoverColor: 'hover:bg-[#EA580C]' },
    { id: 'cancelled', label: 'Cancelados', icon: Ban, color: 'bg-red-600 text-white', hoverColor: 'hover:bg-red-700' }
  ];

  // Orders received before this tab existed are legacy 'received' — treat them as part of "Em Preparação".
  // Archived orders live only in "Pedidos Arquivados", not in Concluídos.
  const matchesTab = (order: Order, tabId: OrderStatus) => {
    if (order.archivedAt) return false;
    return tabId === 'preparing' ? (order.status === 'preparing' || order.status === 'received') : order.status === tabId;
  };

  const [filters, setFilters] = useState<OrderFilterState>(() => defaultOrderFilters());
  const productOptions = useMemo(() => productOptionsFromOrders(orders), [orders]);
  const customerOptions = useMemo(() => customerOptionsFromOrders(orders), [orders]);
  // Date/product/person filters apply across every tab (and its count);
  // the tab then narrows by status on top of that.
  const ordersMatchingFilters = useMemo(() => applyOrderFilters(orders, filters), [orders, filters]);

  // Newest first — as new orders arrive they appear at the top, and older
  // ones are pushed further down the list over time.
  const filteredOrders = ordersMatchingFilters
    .filter(o => matchesTab(o, activeTab))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const completedToArchive = ordersMatchingFilters.filter(o => matchesTab(o, 'delivered'));
  const archivedCount = orders.filter(o => o.archivedAt).length;

  // Archive grouped by the day the order was placed, newest day first.
  const archivedByDay = useMemo(() => {
    const groups = new Map<string, Order[]>();
    ordersMatchingFilters
      .filter(o => o.archivedAt)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .forEach(o => {
        const key = localDayKey(o.createdAt);
        const list = groups.get(key);
        if (list) list.push(o);
        else groups.set(key, [o]);
      });
    return Array.from(groups.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [ordersMatchingFilters]);

  // Planilha: one page per day that actually had orders (archived ones
  // included — it's the full log of the day), oldest page first, and rows in
  // arrival order within each day.
  const sheetDays = useMemo(() => {
    const groups = new Map<string, Order[]>();
    ordersMatchingFilters.forEach(o => {
      const key = localDayKey(o.createdAt);
      const list = groups.get(key);
      if (list) list.push(o);
      else groups.set(key, [o]);
    });
    groups.forEach(list => list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [ordersMatchingFilters]);
  const sheetIndex = (() => {
    const idx = sheetDayKey ? sheetDays.findIndex(([key]) => key === sheetDayKey) : -1;
    return idx >= 0 ? idx : sheetDays.length - 1;
  })();
  const currentSheetDay = sheetIndex >= 0 ? sheetDays[sheetIndex] : null;

  const sheetStatusStyle = (status: OrderStatus): { label: string; className: string } => {
    // Light fill of the status color, with the border and text in the same
    // darker shade. Literal hex on purpose: index.css remaps Tailwind's
    // emerald/blue scales to orange for the theme, which turned "Concluído"
    // orange when it used emerald-* classes.
    if (status === 'dispatched') return { label: 'A Caminho', className: 'bg-[#FDE047] text-[#854D0E] border-[#854D0E]' };
    if (status === 'delivered') return { label: 'Concluído', className: 'bg-[#86EFAC] text-[#166534] border-[#166534]' };
    if (status === 'cancelled') return { label: 'Cancelado', className: 'bg-[#FCA5A5] text-[#991B1B] border-[#991B1B]' };
    return { label: 'Em Preparação', className: 'bg-[#FDBA74] text-[#9A3412] border-[#9A3412]' };
  };

  const shortDay = (dayKey: string) => {
    const [, m, d] = dayKey.split('-');
    return `${d}/${m}`;
  };

  const handleArchiveCompleted = () => {
    if (completedToArchive.length === 0) return;
    if (window.confirm(`Arquivar ${completedToArchive.length} pedido(s) concluído(s)? Eles saem da coluna "Concluídos" e ficam em "Pedidos Arquivados", separados por dia.`)) {
      archiveOrders(completedToArchive.map(o => o.id));
    }
  };

  // Prepares the WhatsApp message for the order's current status
  const openWhatsAppMessage = (order: Order) => {
    // Opening text comes from the editable templates ("Editar Mensagens");
    // the order summary below is still appended automatically.
    const templates = getMessageTemplates(visualConfig);
    const statusTemplate = order.status === 'received' ? templates.orderReceived
      : order.status === 'preparing' ? templates.orderPreparing
      : order.status === 'dispatched' ? templates.orderDispatched
      : order.status === 'delivered' ? templates.orderDelivered
      : templates.orderCancelled;
    let text = fillMessageTemplate(statusTemplate, {
      nome: order.customerName,
      restaurante: visualConfig.establishmentName,
      pedido: formatOrderCode(order)
    }) + '\n';

    text += `\n*Resumo do Pedido:*\n`;
    order.items.forEach(item => {
      const removedText = item.removedIngredients && item.removedIngredients.length > 0 ? ` [Sem: ${item.removedIngredients.join(', ')}]` : '';
      const extrasText = item.extras && item.extras.length > 0 ? ` [+ ${item.extras.map(ex => `${ex.quantity}x ${ex.name}`).join(', ')}]` : '';
      const notesText = item.notes ? ` (Obs: ${item.notes})` : '';
      text += `- ${item.quantity}x ${item.product.name}${removedText}${extrasText}${notesText}\n`;
    });

    if (order.couponCode) {
      text += `\n🎟️ *Cupom aplicado:* ${order.couponCode}${order.discountAmount ? ` (-R$ ${formatCurrency(order.discountAmount)})` : ''}\n`;
    }
    text += `\n*Total:* R$ ${formatCurrency(order.total)}\n`;
    let paymentFormatted = order.paymentMethod === 'credit_card' || order.paymentMethod === 'debit_card'
      ? 'Cartão'
      : order.paymentMethod.replace('_', ' ').toUpperCase();
    if (order.paymentMethod === 'cash') {
      if (order.needsChange) {
        const noteVal = parseCashAmount(order.changeAmount || '');
        const changeVal = noteVal > order.total ? noteVal - order.total : 0;
        const noteFormatted = noteVal > 0 ? `R$ ${noteVal.toFixed(2).replace('.', ',')}` : order.changeAmount;
        const changeFormatted = changeVal > 0 ? ` (Troco: R$ ${changeVal.toFixed(2).replace('.', ',')})` : '';
        paymentFormatted = `DINHEIRO - Para ${noteFormatted}${changeFormatted}`;
      } else {
        paymentFormatted = `DINHEIRO (Sem troco)`;
      }
    }
    text += `*Forma de Pagamento:* ${paymentFormatted}\n`;
    if (order.deliveryMethod === 'delivery') {
      text += `📍 *Endereço:* ${order.customerAddress || 'Não fornecido'}\n`;
    } else {
      text += `🏬 *Método:* Retirada no balcão\n`;
    }

    text += `\n📱 Qualquer dúvida, é só responder esta mensagem.`;

    setCustomWhatsText(text);
    setSelectedOrderForWhats(order);
  };

  const getNextStatus = (current: OrderStatus): OrderStatus | null => {
    if (current === 'received') return 'preparing';
    if (current === 'preparing') return 'dispatched';
    if (current === 'dispatched') return 'delivered';
    return null;
  };

  const getStatusActionLabel = (current: OrderStatus): string => {
    if (current === 'received') return 'Aceitar e Preparar';
    if (current === 'preparing') return 'Despachar / Enviar';
    if (current === 'dispatched') return 'Marcar como Entregue';
    return '';
  };

  // 'preparing' has no previous stage (legacy 'received' isn't a tab anymore),
  // and 'cancelled' can't be undone — cancelling already reversed its metrics.
  const getPreviousStatus = (current: OrderStatus): OrderStatus | null => {
    if (current === 'dispatched') return 'preparing';
    if (current === 'delivered') return 'dispatched';
    return null;
  };

  const handleRevertStatus = (order: Order, previousStatus: OrderStatus) => {
    const label = tabs.find(t => t.id === previousStatus)?.label ?? previousStatus;
    // Leaving 'delivered' claws back the loyalty points and the automatic
    // Receita (see updateOrderStatus in AppContext) — worth a confirmation.
    const message = order.status === 'delivered'
      ? `Voltar o pedido ${formatOrderCode(order)} para "${label}"? Os pontos de fidelidade e a receita gerados na entrega serão removidos.`
      : `Voltar o pedido ${formatOrderCode(order)} para "${label}"?`;
    if (window.confirm(message)) {
      updateOrderStatus(order.id, previousStatus);
    }
  };

  const renderOrderCard = (order: Order) => {
      const isArchived = !!order.archivedAt;
      // Archived orders are read-only history: no stage moves or cancelling
      // until they're taken back out with "Desarquivar".
      const nextStatus = isArchived ? null : getNextStatus(order.status);
      const previousStatus = isArchived ? null : getPreviousStatus(order.status);
      return (
        <div 
          key={order.id} 
          className="bg-[#141210] rounded-2xl border border-[#2A211A] shadow-sm hover:border-[#3A2E24] transition-all flex flex-col justify-between overflow-hidden"
        >
          {/* Card Top */}
          <div className="p-5">
            <div className="flex items-center justify-between mb-4 border-b border-[#2A211A] pb-3">
              <div>
                <span className="text-xs font-mono font-bold text-[#FB923C]">{formatOrderCode(order)}</span>
                <p className="text-sm font-semibold text-[#F5F0EA] mt-0.5 truncate">{order.customerName}</p>
              </div>
              <span className="text-xs font-mono font-medium text-slate-300 bg-[#0C0A08] border border-[#2A211A] px-2 py-0.5 rounded-md">
                {new Date(order.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })} {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>

            {/* Order Items */}
            <div className="space-y-2 mb-4">
              {order.items.map((item, idx) => (
                <div key={idx} className="flex justify-between items-start text-xs text-slate-300">
                  <div className="flex-1">
                    <span className="font-bold text-[#F97316] font-mono mr-1">{item.quantity}x</span>
                    <span className="font-medium text-slate-200">{item.product.name}</span>
                    {item.comboFlavors && item.comboFlavors.length > 0 && (
                      <p className="text-[10px] text-[#FB923C] font-bold mt-0.5 ml-5">
                        🍣 Sabores: {item.comboFlavors.map(f => `${f.pieces}x ${f.flavorName}`).join(', ')}
                      </p>
                    )}
                    {item.halfAndHalf && (
                      <p className="text-[10px] text-[#FB923C] font-bold mt-0.5 ml-5">
                        🍣 Meio a Meio: {item.halfAndHalf.flavor1} / {item.halfAndHalf.flavor2}
                      </p>
                    )}
                    {item.removedIngredients && item.removedIngredients.length > 0 && (
                      <p className="text-[10px] text-red-400 font-bold mt-0.5 ml-5 flex items-center gap-1">
                        <span>⛔ RETIRAR:</span>
                        <span className="line-through">{item.removedIngredients.join(', ')}</span>
                      </p>
                    )}
                    {item.extras && item.extras.length > 0 && (
                      <p className="text-[10px] text-emerald-400 font-bold mt-0.5 ml-5">
                        ➕ {item.extras.map(ex => `${ex.quantity}x ${ex.name}`).join(', ')}
                      </p>
                    )}
                    {item.notes && (
                      <p className="text-[10px] text-amber-300 italic mt-0.5 ml-5">"Obs: {item.notes}"</p>
                    )}
                  </div>
                  <span className="font-mono text-[#A8A29A]">
                    R$ {formatCurrency(getUnitPrice(item.product) * item.quantity + (item.extras || []).reduce((s, ex) => s + safeNumber(ex.price) * safeNumber(ex.quantity), 0))}
                  </span>
                </div>
              ))}
            </div>

            {/* Payment and Delivery Mode */}
            <div className="space-y-1.5 border-t border-[#2A211A] pt-3 text-[11px] text-[#A8A29A] font-mono">
              <div className="flex justify-between">
                <span>
                  Forma: {(() => {
                    if (order.paymentMethod === 'credit_card' || order.paymentMethod === 'debit_card') return 'Cartão';
                    if (order.paymentMethod !== 'cash') return order.paymentMethod.replace('_', ' ').toUpperCase();
                    if (!order.needsChange) return 'DINHEIRO (Sem troco)';
                    const noteVal = parseCashAmount(order.changeAmount || '');
                    const changeVal = noteVal > order.total ? noteVal - order.total : 0;
                    const noteFormatted = noteVal > 0 ? `R$ ${noteVal.toFixed(2).replace('.', ',')}` : order.changeAmount;
                    const changeFormatted = changeVal > 0 ? ` [Troco: R$ ${changeVal.toFixed(2).replace('.', ',')}]` : '';
                    return `DINHEIRO (Para ${noteFormatted}${changeFormatted})`;
                  })()}
                </span>
                <span className="text-[#FB923C] font-semibold">{order.deliveryMethod === 'pickup' ? 'RETIRADA NO LOCAL' : order.deliveryMethod.toUpperCase()}</span>
              </div>
              {order.deliveryMethod === 'delivery' && (
                <div className="text-slate-300 truncate mt-1">
                  📍 {order.customerAddress}
                </div>
              )}
              {order.couponCode && (
                <div className="flex justify-between items-center pt-1">
                  <span className="text-emerald-400 font-semibold">
                    🎟️ Cupom: {order.couponCode}
                  </span>
                  {!!order.discountAmount && (
                    <span className="text-emerald-400 font-semibold">
                      - R$ {formatCurrency(order.discountAmount)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Card Footer Actions */}
          <div className="p-4 bg-[#181512] border-t border-[#2A211A]">
          {/* Stacked (price block, then actions) at every width — the
              card's own column width shrinks with the grid (1/2/3
              columns), so even a "desktop" viewport can give this
              footer no more room than a phone does; a side-by-side
              layout gated by viewport alone kept clipping the
              next-status button under those narrower columns. */}
          <div className="flex flex-col gap-3">
            <div className="font-mono text-xs space-y-0.5 min-w-0 shrink-0">
              <div className="flex justify-between gap-3 text-[#A8A29A]">
                <span>Subtotal:</span>
                <span>R$ {formatCurrency(order.total + order.discountAmount - order.deliveryFee)}</span>
              </div>
              {order.deliveryFee > 0 && (
                <div className="flex justify-between gap-3 text-[#A8A29A]">
                  <span>Taxa:</span>
                  <span>R$ {formatCurrency(order.deliveryFee)}</span>
                </div>
              )}
              {/* Without this line, Subtotal + Taxa didn't add up to Total on couponed orders. */}
              {order.discountAmount > 0 && (
                <div className="flex justify-between gap-3 text-[#A8A29A]">
                  <span>Desconto{order.couponCode ? ` (${order.couponCode})` : ''}:</span>
                  <span>- R$ {formatCurrency(order.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-[#A8A29A]">Total:</span>
                <span className="text-sm font-extrabold text-[#F5F0EA]">R$ {formatCurrency(order.total)}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap justify-end">
              {order.status !== 'cancelled' && !isArchived && (
                <button
                  onClick={() => {
                    if (window.confirm(`Cancelar o pedido ${formatOrderCode(order)}? Ele vai para a coluna "Cancelados" e a ação não pode ser desfeita.`)) {
                      updateOrderStatus(order.id, 'cancelled');
                    }
                  }}
                  className="p-2 rounded-lg bg-[#1F0B0B] text-red-400 border border-[#4A1616] hover:bg-[#2A0F0F] hover:text-red-300 transition-colors cursor-pointer"
                  title="Cancelar Pedido"
                >
                  <Ban className="w-4.5 h-4.5" />
                </button>
              )}

              {/* Editing is only possible before archiving — archived
                  orders are frozen history. Cancelled ones too, since their
                  metrics were already reversed. */}
              {order.status !== 'cancelled' && !isArchived && (
                <button
                  onClick={() => setEditingOrder(order)}
                  className="p-2 rounded-lg bg-[#1F1209] text-[#F97316] border border-[#4A2A10] hover:bg-[#2A180C] transition-colors cursor-pointer"
                  title="Editar Pedido"
                >
                  <Pencil className="w-4.5 h-4.5" />
                </button>
              )}

              {order.status === 'cancelled' && (
                <button
                  onClick={() => {
                    if (window.confirm(`Excluir o pedido ${formatOrderCode(order)}? Essa ação não pode ser desfeita.`)) {
                      deleteOrder(order.id);
                    }
                  }}
                  className="p-2 rounded-lg bg-[#1F0B0B] text-red-400 border border-[#4A1616] hover:bg-[#2A0F0F] hover:text-red-300 transition-colors cursor-pointer"
                  title="Excluir Pedido"
                >
                  <Trash2 className="w-4.5 h-4.5" />
                </button>
              )}

              <button
                onClick={() => handlePrintOrder(order)}
                className={
                  printErrors[order.id]
                    ? 'p-2 rounded-lg bg-[#2A0F0F] text-red-400 border border-red-500/60 hover:bg-[#3A1515] transition-colors cursor-pointer animate-pulse'
                    : 'p-2 rounded-lg bg-[#1F1209] text-[#F97316] border border-[#4A2A10] hover:bg-[#2A180C] transition-colors cursor-pointer'
                }
                title={printErrors[order.id] ? `Falha ao imprimir — clique para tentar novamente (${printErrors[order.id]})` : (hasEverPrintedOrder(order.id) ? 'Reimprimir Pedido' : 'Imprimir Pedido')}
              >
                <Printer className="w-4.5 h-4.5" />
              </button>

              <button
                onClick={() => openWhatsAppMessage(order)}
                className="p-2 rounded-lg bg-[#1F1209] text-[#F97316] border border-[#4A2A10] hover:bg-[#2A180C] transition-colors cursor-pointer"
                title="Enviar Status WhatsApp"
              >
                <MessageSquare className="w-4.5 h-4.5" />
              </button>

              {order.status === 'delivered' && !isArchived && (
                <button
                  onClick={() => archiveOrders([order.id])}
                  className="p-2 rounded-lg bg-[#1F1209] text-[#F97316] border border-[#4A2A10] hover:bg-[#2A180C] transition-colors cursor-pointer"
                  title="Arquivar Pedido"
                >
                  <Archive className="w-4.5 h-4.5" />
                </button>
              )}

              {isArchived && (
                <button
                  onClick={() => unarchiveOrder(order.id)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#141210] text-slate-300 border border-[#2A211A] hover:bg-[#2A211A] hover:text-[#F5F0EA] transition-colors text-xs font-bold cursor-pointer"
                  title="Devolver para a coluna Concluídos"
                >
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  <span>Desarquivar</span>
                </button>
              )}

              {previousStatus && (
                <button
                  onClick={() => handleRevertStatus(order, previousStatus)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#141210] text-slate-300 border border-[#2A211A] hover:bg-[#2A211A] hover:text-[#F5F0EA] transition-colors text-xs font-bold cursor-pointer"
                  title="Voltar para a etapa anterior"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Voltar</span>
                </button>
              )}

              {nextStatus && (
                <button
                  onClick={() => updateOrderStatus(order.id, nextStatus)}
                  className="flex items-center gap-1 px-3.5 py-1.5 btn-sushi-primary text-white text-xs font-bold shadow-md cursor-pointer"
                >
                  <span>{getStatusActionLabel(order.status)}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          {printErrors[order.id] ? (
            <p className="text-[10px] text-red-400 font-semibold mt-2 text-right">
              Falha ao imprimir: {printErrors[order.id]} — clique no ícone de impressora para tentar novamente.
            </p>
          ) : printFeedback?.id === order.id && (
            <p className="text-[10px] text-emerald-400 font-semibold mt-2 text-right">{printFeedback.message}</p>
          )}
          </div>
        </div>
      );
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-[#0C0A08] font-sans text-slate-100" id="sushi-orders-manager">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <span className="text-[10px] font-mono font-bold text-[#FB923C] uppercase tracking-widest">Painel Operacional</span>
          <h2 className="text-2xl font-display font-extrabold text-[#F5F0EA] tracking-tight mt-0.5">{showArchived ? 'Pedidos Arquivados' : showSheet ? 'Planilha de Pedidos' : 'Gestão de Pedidos'}</h2>
          <p className="text-xs text-[#A8A29A] mt-0.5">
            {showArchived
              ? 'Histórico dos pedidos concluídos que foram arquivados, separados por dia.'
              : showSheet
                ? 'Todos os pedidos do dia por ordem de chegada, uma página por dia.'
                : 'Monitore e gerencie o fluxo de entrega, atualize status dos clientes e despache pedidos.'}
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap md:justify-end">
          <button
            onClick={() => setShowMessagesEditor(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#2A211A] bg-[#141210] text-slate-200 hover:bg-[#2A211A] hover:text-[#F5F0EA] transition-colors cursor-pointer text-xs font-bold"
            title="Editar as mensagens enviadas aos clientes pelo WhatsApp"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[#FB923C]" />
            <span>Editar Mensagens</span>
          </button>

          {view === 'board' && (
            <button
              onClick={() => { setSheetDayKey(null); setView('sheet'); }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#2A211A] bg-[#141210] text-slate-200 hover:bg-[#2A211A] hover:text-[#F5F0EA] transition-colors cursor-pointer text-xs font-bold"
              title="Ver os pedidos em forma de planilha, por dia"
            >
              <Table2 className="w-3.5 h-3.5 shrink-0 text-[#FB923C]" />
              <span>Planilha</span>
            </button>
          )}

          {view === 'board' && (
            <button
              onClick={handleArchiveCompleted}
              disabled={completedToArchive.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#4A2A10] bg-[#1F1209] text-[#F97316] hover:bg-[#2A180C] transition-colors cursor-pointer text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
              title="Mover todos os pedidos concluídos para Pedidos Arquivados"
            >
              <Archive className="w-3.5 h-3.5 shrink-0" />
              <span>Arquivar Concluídos ({completedToArchive.length})</span>
            </button>
          )}

          <button
            onClick={() => setView(view === 'board' ? 'archived' : 'board')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border transition-colors cursor-pointer text-xs font-bold ${
              view !== 'board'
                ? 'border-[#2A211A] bg-[#141210] text-slate-300 hover:bg-[#2A211A] hover:text-[#F5F0EA]'
                : 'border-[#F97316] bg-gradient-to-r from-[#C2410C] to-[#F97316] text-white shadow-md shadow-orange-950/40'
            }`}
          >
            {view !== 'board' ? <ArrowLeft className="w-3.5 h-3.5 shrink-0" /> : <Archive className="w-3.5 h-3.5 shrink-0" />}
            <span>{view !== 'board' ? 'Voltar aos Pedidos' : `Pedidos Arquivados (${archivedCount})`}</span>
          </button>

          {view === 'board' && activeTab === 'cancelled' && filteredOrders.length > 0 && (
            <button
              onClick={() => {
                if (window.confirm(`Excluir todos os ${filteredOrders.length} pedidos cancelados? Essa ação não pode ser desfeita.`)) {
                  filteredOrders.forEach(o => deleteOrder(o.id));
                }
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#4A1616] bg-[#1F0B0B] text-red-400 hover:bg-[#2A0F0F] hover:text-red-300 transition-colors cursor-pointer text-xs font-bold"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Excluir Todos os Cancelados</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="mb-4">
        <OrderFiltersBar
          value={filters}
          onChange={setFilters}
          productOptions={productOptions}
          customerOptions={customerOptions}
          resultCount={ordersMatchingFilters.length}
        />
      </div>

      {/* Tabs */}
      {view === 'board' && (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {tabs.map(tab => {
          const Icon = tab.icon;
          const count = ordersMatchingFilters.filter(o => matchesTab(o, tab.id)).length;
          const isActive = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-between p-3.5 sm:p-4 rounded-xl border transition-all text-left cursor-pointer min-w-0 ${
                isActive 
                  ? 'bg-gradient-to-r from-[#C2410C] to-[#F97316] text-white border-[#F97316] shadow-md shadow-orange-950/40' 
                  : 'bg-[#141210] text-slate-300 border-[#2A211A] hover:border-[#3A2E24]'
              }`}
            >
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 pr-1">
                <div className={`p-2 rounded-lg shrink-0 ${isActive ? 'bg-white/20 text-white' : 'bg-[#181512] text-[#A8A29A] border border-[#2A211A]'}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-display font-bold leading-tight whitespace-normal">
                    {tab.label}
                  </p>
                </div>
              </div>

              <span className={`inline-flex items-center justify-center px-2 py-0.5 min-w-[24px] h-6 rounded-full font-mono text-xs font-black leading-none shrink-0 transition-colors ${
                count === 0
                  ? isActive ? 'bg-white/20 text-white' : 'bg-[#181512] text-[#A8A29A]/70 border border-[#2A211A]'
                  : isActive ? 'bg-white text-[#C2410C] shadow-xs' : 'bg-[#181512] text-[#FB923C] border border-[#2A211A]'
              }`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>
      )}

      {/* Content Grid */}
      {showSheet ? (
        !currentSheetDay ? (
          <div className="bg-[#141210] p-12 text-center rounded-2xl border border-[#2A211A] shadow-sm">
            <Table2 className="w-12 h-12 text-[#A8A29A]/50 mx-auto mb-4" />
            <h4 className="text-lg font-bold text-[#F5F0EA]">Nenhum pedido para mostrar</h4>
            <p className="text-sm text-[#A8A29A] mt-1">
              {ordersMatchingFilters.length !== orders.length
                ? 'Nenhum pedido corresponde aos filtros selecionados.'
                : 'Os pedidos aparecem aqui assim que chegarem.'}
            </p>
          </div>
        ) : (
          <div className="bg-[#141210] rounded-2xl border border-[#2A211A] shadow-sm overflow-hidden">
            {/* Day pages */}
            <div className="flex items-center gap-2 p-3 border-b border-[#2A211A] bg-[#181512]">
              <button
                onClick={() => setSheetDayKey(sheetDays[sheetIndex - 1][0])}
                disabled={sheetIndex <= 0}
                className="p-2 rounded-lg bg-[#141210] text-slate-300 border border-[#2A211A] hover:bg-[#2A211A] hover:text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                title="Dia anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 overflow-x-auto flex-1 min-w-0">
                {sheetDays.map(([key], idx) => (
                  <button
                    key={key}
                    onClick={() => setSheetDayKey(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer shrink-0 ${
                      idx === sheetIndex
                        ? 'bg-gradient-to-r from-[#C2410C] to-[#F97316] text-white border-[#F97316]'
                        : 'bg-[#141210] text-[#A8A29A] border-[#2A211A] hover:text-white hover:border-[#3A2E24]'
                    }`}
                  >
                    {shortDay(key)}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setSheetDayKey(sheetDays[sheetIndex + 1][0])}
                disabled={sheetIndex >= sheetDays.length - 1}
                className="p-2 rounded-lg bg-[#141210] text-slate-300 border border-[#2A211A] hover:bg-[#2A211A] hover:text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                title="Próximo dia"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#2A211A]">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#FB923C]" />
                <h3 className="text-sm font-display font-bold text-[#F5F0EA]">{formatDayHeading(currentSheetDay[0])}</h3>
              </div>
              <span className="text-xs font-mono text-[#A8A29A]">
                {currentSheetDay[1].length} {currentSheetDay[1].length === 1 ? 'pedido' : 'pedidos'}
              </span>
            </div>

            <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[520px]">
              <thead>
                <tr className="bg-[#0C0A08] text-[10px] font-mono uppercase tracking-wider text-[#A8A29A]">
                  <th className="text-left font-bold px-4 py-2.5 w-20 sm:w-28">Horário</th>
                  <th className="text-left font-bold px-4 py-2.5 w-28 sm:w-40">Horário para a Entrega</th>
                  <th className="text-left font-bold px-4 py-2.5">Nome do Cliente</th>
                  <th className="text-left font-bold px-4 py-2.5 w-32 sm:w-44">Status de Entrega</th>
                </tr>
              </thead>
              <tbody>
                {currentSheetDay[1].map((order, idx) => {
                  const status = sheetStatusStyle(order.status);
                  const estimate = computeDeliveryEstimate(new Date(order.createdAt), visualConfig.deliveryTime);
                  return (
                    <tr key={order.id} className={`border-t border-[#2A211A] ${idx % 2 === 1 ? 'bg-[#181512]' : ''}`}>
                      <td className="px-4 py-2.5 font-mono text-slate-300 whitespace-nowrap">
                        {new Date(order.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#FB923C] whitespace-nowrap">
                        {!estimate
                          ? '—'
                          : !estimate.from || !estimate.to
                            ? estimate.raw
                            : estimate.from === estimate.to
                              ? `~${estimate.from}`
                              : `${estimate.from} – ${estimate.to}`}
                      </td>
                      <td className="px-4 py-2.5 text-[#F5F0EA] font-medium break-words">{order.customerName}</td>
                      <td className="px-4 py-2.5">
                        <span className={`block w-full text-center px-2.5 py-1.5 rounded-md border-2 text-[11px] font-bold whitespace-nowrap ${status.className}`}>
                          {status.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        )
      ) : showArchived ? (
        archivedByDay.length === 0 ? (
          <div className="bg-[#141210] p-12 text-center rounded-2xl border border-[#2A211A] shadow-sm">
            <Archive className="w-12 h-12 text-[#A8A29A]/50 mx-auto mb-4" />
            <h4 className="text-lg font-bold text-[#F5F0EA]">Nenhum pedido arquivado</h4>
            <p className="text-sm text-[#A8A29A] mt-1">
              {archivedCount > 0
                ? 'Nenhum pedido arquivado corresponde aos filtros selecionados.'
                : 'Use "Arquivar Concluídos" para mover os pedidos concluídos para cá.'}
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {archivedByDay.map(([dayKey, dayOrders]) => (
              <section key={dayKey}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-2 border-b border-[#2A211A]">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-[#FB923C]" />
                    <h3 className="text-sm font-display font-bold text-[#F5F0EA]">{formatDayHeading(dayKey)}</h3>
                  </div>
                  <span className="text-xs font-mono text-[#A8A29A]">
                    {dayOrders.length} {dayOrders.length === 1 ? 'pedido' : 'pedidos'} · R$ {formatCurrency(dayOrders.reduce((sum, o) => sum + safeNumber(o.total), 0))}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {dayOrders.map(o => <OrderCardBoundary key={o.id} order={o} render={renderOrderCard} />)}
                </div>
              </section>
            ))}
          </div>
        )
      ) : filteredOrders.length === 0 ? (
        <div className="bg-[#141210] p-12 text-center rounded-2xl border border-[#2A211A] shadow-sm">
          <ShoppingBag className="w-12 h-12 text-[#A8A29A]/50 mx-auto mb-4" />
          <h4 className="text-lg font-bold text-[#F5F0EA]">Sem pedidos nesta coluna</h4>
          <p className="text-sm text-[#A8A29A] mt-1">
            {ordersMatchingFilters.length !== orders.length
              ? 'Nenhum pedido deste status corresponde aos filtros selecionados.'
              : 'Não há nenhum pedido no status selecionado no momento.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredOrders.map(o => <OrderCardBoundary key={o.id} order={o} render={renderOrderCard} />)}
        </div>
      )}

      {showMessagesEditor && <MessageTemplatesModal onClose={() => setShowMessagesEditor(false)} />}

      {editingOrder && <OrderEditModal order={editingOrder} onClose={() => setEditingOrder(null)} />}

      {/* STATUS MESSAGE → customer's WhatsApp */}
      {selectedOrderForWhats && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#141210] rounded-2xl border border-[#2A211A] w-full max-w-lg shadow-2xl overflow-hidden flex flex-col text-slate-100">
            <div className="p-5 border-b border-[#2A211A] flex items-center justify-between bg-gradient-to-r from-[#C2410C] to-[#F97316] text-white">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-5 h-5 fill-white" />
                <div>
                  <h3 className="font-display font-bold">Avisar o cliente no WhatsApp</h3>
                  <p className="text-[10px] text-orange-100 font-mono uppercase tracking-wider">Status do pedido</p>
                </div>
              </div>
              <button 
                onClick={() => setSelectedOrderForWhats(null)}
                className="p-1 rounded-lg text-orange-100 hover:bg-orange-700/50 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {whatsUrl ? (
                <p className="text-xs text-slate-300">Confira a mensagem e abra a conversa. O envio é feito por você, no WhatsApp.</p>
              ) : (
                <div role="alert" className="flex items-center gap-2.5 text-xs text-red-300 bg-red-500/10 p-3 rounded-xl border border-red-500/30">
                  <AlertCircle className="w-4.5 h-4.5 text-red-400 shrink-0" />
                  <span>O telefone deste pedido não é válido. Confira o DDD e o número em “Editar pedido” e tente de novo.</span>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Celular do cliente</label>
                <div className="flex items-center gap-2 bg-[#181512] px-3 py-2 rounded-lg text-slate-200 border border-[#2A211A] text-sm font-mono">
                  <Phone className="w-3.5 h-3.5 text-[#FB923C]" />
                  <span>{selectedOrderForWhats.customerPhone} ({selectedOrderForWhats.customerName})</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Mensagem</label>
                <textarea
                  rows={8}
                  value={customWhatsText}
                  onChange={(e) => setCustomWhatsText(e.target.value)}
                  className="w-full px-3.5 py-3 text-xs input-sushi focus:outline-none font-mono leading-relaxed resize-none"
                />
              </div>
            </div>

            <div className="p-4 bg-[#181512] border-t border-[#2A211A] flex gap-2 justify-end">
              <button
                onClick={() => setSelectedOrderForWhats(null)}
                className="px-4 py-2 bg-[#141210] hover:bg-[#2A211A] text-slate-300 text-xs font-semibold rounded-lg border border-[#2A211A] transition-colors cursor-pointer"
              >
                Cancelar
              </button>

              {/* A real link, not window.open: the browser never blocks it. */}
              {whatsUrl && (
                <a
                  href={whatsUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setSelectedOrderForWhats(null)}
                  className="flex items-center gap-1.5 px-4 py-2 btn-sushi-primary text-white text-xs font-bold shadow-md cursor-pointer"
                >
                  <span>Abrir no WhatsApp</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
