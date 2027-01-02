import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import PlanRenewalOverlay from './PlanRenewalOverlay';
import { useAuth } from '../context/AuthContext';
import { useSyncPending } from '../lib/retry';
import { publicMenuUrl } from '../lib/menuSlug';
import {
  LayoutDashboard,
  ShoppingBag,
  Users,
  TrendingUp,
  BarChart3,
  Printer,
  Sparkles,
  Palette,
  LogOut,
  ArrowLeft,
  Globe,
  Copy,
  ExternalLink,
  X,
  ShieldAlert,
  MessageCircle,
  Loader2,
  PlayCircle,
  Store
} from 'lucide-react';
import { HashiIcon, SushiRollIcon, SushiLogoEmblem, WasabiTag } from './SushiIcons';
import { useLogoHome } from '../hooks/useLogoHome';

interface SidebarProps {
  isMobile?: boolean;
  onCloseMobile?: () => void;
}

export default function Sidebar({ isMobile, onCloseMobile }: SidebarProps = {}) {
  const { currentView, setCurrentView, visualConfig, menuLinkUnconfirmed, currentPlan, planStatus, cancelPlan, subscriptionStatusRaw, subscriptionPeriodEnd, setIsAdmin, setLoggedIn, isDemoMode, customPlanPrice, ordersCatchup } = useApp();
  // Cortesia account with a custom price (Komy Sushi): may pay voluntarily.
  const [payPlanOpen, setPayPlanOpen] = useState(false);
  const customPriceLabel = customPlanPrice
    ? `R$ ${customPlanPrice.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
    : '';
  const subscriptionCancellable = ['trialing', 'active', 'past_due'].includes(subscriptionStatusRaw);
  const accessUntil = subscriptionPeriodEnd ? new Date(subscriptionPeriodEnd).toLocaleDateString('pt-BR') : null;
  const { logout } = useAuth();
  const goLogoHome = useLogoHome();
  const [copied, setCopied] = useState(false);
  const syncPending = useSyncPending();

  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'orders', label: 'Pedidos', icon: HashiIcon, badge: 'Ao Vivo' },
    { id: 'menu_manager', label: 'Cardápio', icon: SushiRollIcon },
    { id: 'customers', label: 'Clientes & Fidelidade', icon: Users },
    { id: 'financial', label: 'Financeiro', icon: TrendingUp },
    { id: 'markets', label: 'Mercados', icon: Store },
    { id: 'analytics_advanced', label: 'Analytics Avançado', icon: BarChart3 },
    { id: 'printing', label: 'Impressão', icon: Printer },
    { id: 'customizer', label: 'Personalização', icon: Palette },
    { id: 'ai_assistant', label: 'Sushi AI Studio', icon: Sparkles, highlight: true },
    { id: 'tutorials', label: 'Vídeos Tutoriais', icon: PlayCircle },
  ];

  // Only the saved link: without one there is nothing to copy or test yet.
  const activeSlug = visualConfig.menuSlug;
  const supportWhatsappUrl = 'https://wa.me/5543996787495?text=' + encodeURIComponent('Olá! Preciso de ajuda com o Zushy.');

  const handleNavClick = (viewId: string) => {
    setCurrentView(viewId);
    if (onCloseMobile) onCloseMobile();
  };

  return (
    <aside 
      className={`${
        isMobile 
          ? 'w-64 bg-[#141210] text-slate-100 flex flex-col h-full font-sans border-r border-[#2A211A]' 
          : 'hidden md:flex w-64 bg-[#141210] text-slate-100 flex-col h-screen shrink-0 font-sans border-r border-[#2A211A]'
      }`} 
      id="sushi-admin-sidebar"
    >
      {/* Brand Header */}
      <div className="p-5 border-b border-[#2A211A] flex items-center justify-between bg-sushi-texture">
        <button
          type="button"
          onClick={() => {
            if (onCloseMobile) onCloseMobile();
            goLogoHome();
          }}
          title={isDemoMode ? 'Voltar para a página inicial' : 'Ir para o Dashboard'}
          className="flex items-center gap-3 text-left cursor-pointer min-w-0"
        >
          <SushiLogoEmblem size={34} />
          <div>
            <h1 className="font-display font-extrabold text-[#F5F0EA] tracking-tight text-base sm:text-lg leading-tight">
              {visualConfig.establishmentName || 'Zushy'}
            </h1>
          </div>
        </button>

        {isMobile && onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="p-1.5 rounded-lg bg-[#181512] text-[#A8A29A] hover:text-[#F5F0EA] border border-[#2A211A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Main Navigation */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        <div className="px-3 flex items-center justify-between mb-2">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29A] font-bold">GERENCIAMENTO</p>
          <span className="w-1.5 h-1.5 rounded-full bg-[#F97316]"></span>
        </div>

        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;
          
          return (
            <button
              key={item.id}
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl transition-all text-xs font-semibold relative group cursor-pointer ${
                isActive 
                  ? 'bg-[#1F1209] text-[#FB923C] border-l-4 border-[#F97316] shadow-sm' 
                  : 'text-[#A8A29A] hover:bg-[#181512] hover:text-[#F5F0EA]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Icon className={`w-4 h-4 shrink-0 transition-colors ${
                  isActive ? 'text-[#F97316]' : 'text-[#A8A29A] group-hover:text-[#F5F0EA]'
                } ${
                  item.highlight && !isActive ? 'text-[#FB923C]' : ''
                }`} />
                <span>{item.label}</span>
              </div>
              
              {item.badge && !isActive && (
                <span className="text-[9px] font-mono border border-[#4A2A10] text-[#FB923C] bg-[#1F1209] px-1.5 py-0.5 rounded-full font-bold">
                  {item.badge}
                </span>
              )}

              {item.highlight && !isActive && (
                <span className="w-2 h-2 rounded-full bg-[#F97316] absolute right-3 top-3.5 animate-pulse shadow-xs shadow-orange-500"></span>
              )}
            </button>
          );
        })}

        <div className="pt-4 border-t border-[#2A211A] my-3"></div>
        <p className="px-3 text-[10px] font-mono uppercase tracking-wider text-[#A8A29A] mb-2 font-bold">CARDÁPIO PÚBLICO</p>
        
        <div className="space-y-2 px-1">
          <button
            onClick={() => {
              setIsAdmin(false);
              setCurrentView('public_menu');
              if (onCloseMobile) onCloseMobile();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#F5F0EA] hover:bg-[#181512] transition-all font-semibold text-left cursor-pointer border border-transparent hover:border-[#2A211A]"
          >
            <Globe className="w-4 h-4 text-[#FB923C]" />
            <span>Visualizar Cardápio</span>
          </button>

          {isDemoMode ? (
            <div className="bg-[#181512] rounded-xl p-3 border border-[#2A211A] space-y-1.5">
              <span className="text-[10px] font-mono font-bold text-[#A8A29A] uppercase tracking-wider">Link do Cardápio</span>
              <p className="text-[11px] text-[#8A837A] leading-relaxed">
                Disponível só depois de criar sua conta — na demonstração, o link real ainda não existe. Use "Visualizar Cardápio" acima para ver a prévia com estes produtos.
              </p>
            </div>
          ) : !activeSlug || menuLinkUnconfirmed ? (
            <div className="bg-[#181512] rounded-xl p-3 border border-[#2A211A] space-y-2">
              <span className="text-[10px] font-mono font-bold text-[#A8A29A] uppercase tracking-wider">Link do Cardápio</span>
              <p className="text-[11px] text-[#A8A29A] leading-relaxed">
                {menuLinkUnconfirmed
                  ? 'Não deu para confirmar qual link está valendo. Salve o link de novo ou recarregue a página.'
                  : 'Falta definir o link. Sem ele, seus clientes não conseguem abrir o cardápio.'}
              </p>
              <button
                type="button"
                onClick={() => handleNavClick('customizer')}
                className="w-full py-2 rounded-lg text-[11px] font-bold bg-gradient-to-r from-[#C2410C] to-[#F97316] text-white hover:opacity-90 transition-all shadow-sm cursor-pointer"
              >
                {menuLinkUnconfirmed ? 'Abrir Personalização' : 'Definir em Personalização'}
              </button>
            </div>
          ) : (
            <div className="bg-[#181512] rounded-xl p-3 border border-[#2A211A] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold text-[#A8A29A] uppercase tracking-wider">Link do Cardápio</span>
                <span className="w-2 h-2 rounded-full bg-[#F97316] animate-pulse" title="Servidor Online"></span>
              </div>
              <div className="text-[11px] font-mono bg-[#0C0A08] p-2 rounded-lg border border-[#2A211A] text-[#FB923C] select-all truncate font-bold">
                ?menu={activeSlug}
              </div>
              <div className="flex gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(publicMenuUrl(activeSlug));
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer ${
                    copied
                      ? 'bg-[#1F1209] text-[#FB923C] border-[#4A2A10]'
                      : 'bg-[#141210] text-[#A8A29A] border-[#2A211A] hover:border-slate-600 hover:text-[#F5F0EA]'
                  }`}
                >
                  <Copy className="w-3 h-3 text-[#A8A29A]" />
                  <span>{copied ? 'Copiado!' : 'Copiar'}</span>
                </button>
                <a
                  href={publicMenuUrl(activeSlug)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] font-bold bg-gradient-to-r from-[#C2410C] to-[#F97316] text-white hover:opacity-90 transition-all shadow-sm cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Testar</span>
                </a>
              </div>
            </div>
          )}
        </div>
      </nav>

      {/* Footer Profile */}
      <div className="p-4 border-t border-[#2A211A] bg-[#0C0A08] space-y-3">
        {!isDemoMode && (
          <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold" title={syncPending ? 'Salvando suas últimas alterações no servidor — não feche esta aba ainda.' : ordersCatchup.unread > 0 ? 'Recarregue a página para ver todos os pedidos.' : ordersCatchup.retrying ? 'Buscando pedidos que chegaram enquanto a conexão falhou.' : 'Todas as alterações já estão salvas no servidor.'}>
            {syncPending ? (
              <>
                <Loader2 className="w-3 h-3 text-[#FB923C] animate-spin shrink-0" />
                <span className="text-[#FB923C]">Salvando alterações...</span>
              </>
            ) : ordersCatchup.unread > 0 ? (
              <span className="text-[#FB923C]">Faltam pedidos na tela</span>
            ) : ordersCatchup.retrying ? (
              <>
                <Loader2 className="w-3 h-3 text-[#FB923C] animate-spin shrink-0" />
                <span className="text-[#FB923C]">Buscando pedidos...</span>
              </>
            ) : (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                <span className="text-[#6B655C]">Tudo salvo</span>
              </>
            )}
          </div>
        )}

        <div className="flex items-center gap-3">
          <img 
            src={visualConfig.logoUrl || "https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=100"} 
            alt="Logo" 
            className="w-9 h-9 rounded-xl object-cover border border-[#2A211A] shadow-xs"
          />
          <div className="min-w-0 flex-1">
            <h4 className="text-xs font-bold text-[#F5F0EA] truncate">{visualConfig.establishmentName}</h4>
            <p className="text-[11px] text-[#A8A29A] truncate">{visualConfig.phone}</p>
          </div>
        </div>

        <a
          href={supportWhatsappUrl}
          target="_blank"
          rel="noreferrer"
          translate="no"
          className="notranslate w-full flex items-center justify-center gap-2 py-2 text-xs text-[#1DA851] hover:opacity-80 transition-all font-semibold cursor-pointer"
        >
          <MessageCircle className="w-3.5 h-3.5 text-[#1DA851]" />
          <span>Suporte Whatsapp</span>
        </a>

        <button
          onClick={async () => {
            if (!(await logout())) return;
            setLoggedIn(false);
            setCurrentView('home');
          }}
          className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs text-[#A8A29A] hover:bg-[#181512] hover:text-[#F5F0EA] transition-all font-semibold border border-[#2A211A] bg-[#141210] shadow-xs cursor-pointer"
        >
          {/* The demo panel has no real session to end — it just goes back
              to the landing page, so it says "Voltar" there. */}
          {isDemoMode ? (
            <ArrowLeft className="w-3.5 h-3.5 text-[#A8A29A]" />
          ) : (
            <LogOut className="w-3.5 h-3.5 text-[#A8A29A]" />
          )}
          <span>{isDemoMode ? 'Voltar' : 'Sair da Sessão'}</span>
        </button>

        {!isDemoMode && (
          subscriptionStatusRaw === 'exempt' && customPlanPrice ? (
            <button
              onClick={() => setPayPlanOpen(true)}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] text-[#FB923C] hover:opacity-80 transition-all font-bold cursor-pointer"
            >
              <span>Pagar plano · {customPriceLabel}/mês</span>
            </button>
          ) : subscriptionStatusRaw === 'exempt' ? (
            <div className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] text-[#A8A29A] font-semibold">
              <span>Plano cortesia</span>
            </div>
          ) : subscriptionCancellable ? (
            <button
              onClick={() => {
                const until = customPlanPrice
                  ? ' Sua conta volta para o plano cortesia e continua liberada.'
                  : accessUntil ? ` Você continua com acesso até ${accessUntil}.` : '';
                if (window.confirm(`Tem certeza que deseja cancelar sua assinatura? Nenhuma nova cobrança será feita no seu cartão.${until}`)) {
                  cancelPlan()
                    .then(() => window.alert('Assinatura cancelada.'))
                    .catch((err: any) => {
                      window.alert(err.message || 'Não foi possível cancelar a assinatura agora. Tente novamente.');
                    });
                }
              }}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] text-[#6B655C] hover:text-red-400 transition-all font-semibold cursor-pointer"
            >
              <ShieldAlert className="w-3 h-3" />
              <span>{customPlanPrice ? `Plano ${customPriceLabel}/mês · Cancelar` : 'Cancelar assinatura'}</span>
            </button>
          ) : (
            <div className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] text-red-400 font-bold">
              <ShieldAlert className="w-3 h-3" />
              <span>
                {subscriptionStatusRaw === 'canceled' && planStatus === 'active' && accessUntil
                  ? `Cancelada · acesso até ${accessUntil}`
                  : subscriptionStatusRaw === 'incomplete' ? 'Assinatura pendente' : 'Assinatura cancelada'}
              </span>
            </div>
          )
        )}
        {payPlanOpen && createPortal(<PlanRenewalOverlay onClose={() => setPayPlanOpen(false)} />, document.body)}
      </div>
    </aside>
  );
}
