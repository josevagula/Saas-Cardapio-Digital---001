import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useApp } from '../context/AppContext';
import WhatsAppFloatingButton, { SUPPORT_WHATSAPP_URL } from './WhatsAppFloatingButton';
import ZushyLogo, { publicImg } from './public/ZushyLogo';
import Seigaiha from './public/Seigaiha';
import { Check, Plus, Menu, X, ChevronRight, LayoutDashboard, Wallet, ShoppingBag, TrendingUp, Bell } from 'lucide-react';

// Landing no novo design (handoff de 2026-11): hero laranja com seigaiha,
// fundo claro, CTA e rodapé escuros. Textos e ações são os do site.

const ACCENT = '#EA580C';

// Fotos do handoff, otimizadas em public/img (400 e 800 px de largura).
type Photo = 'california' | 'maki' | 'salmao' | 'travessa';
const photo = (name: Photo) => ({
  src: publicImg(`${name}-800.webp`),
  srcSet: `${publicImg(`${name}-400.webp`)} 400w, ${publicImg(`${name}-800.webp`)} 800w`,
});

// Barras Seg–Dom do mini painel da hero. Sobem e descem em volta da altura de
// referência, cada uma no seu ritmo, como um painel ao vivo (paradas para quem
// pediu ao sistema para reduzir animações). Sábado fica em destaque.
const BAR_DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const BAR_HEIGHTS = [40, 58, 52, 70, 64, 96, 80];
const BAR_SWING = 10;
const BAR_CYCLE_SECONDS = [4.2, 4.8, 3.9, 4.6, 4.0, 5.0, 3.6];

function LiveRevenueBars() {
  const reduceMotion = useReducedMotion();
  return (
    <div className="relative mt-4">
      {/* Linhas de grade tracejadas atrás das barras */}
      <div className="absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between pointer-events-none" aria-hidden="true">
        {[0, 1, 2, 3].map((n) => (
          <div key={n} className="border-t border-dashed border-[#EADFD8]" />
        ))}
      </div>
      <div className="relative flex items-end gap-2 sm:gap-2.5 h-[128px]">
      {BAR_HEIGHTS.map((h, i) => (
        <div key={BAR_DAYS[i]} className="flex-1 h-full flex flex-col items-center justify-end gap-1.5">
          {i === 5 && (
            <span className="mb-1.5 whitespace-nowrap rounded-md bg-zu-ink text-white text-[10px] font-bold px-1.5 py-0.5 shadow-md">
              R$ 3.920
            </span>
          )}
          <motion.div
            className="w-full rounded-t-md"
            style={{
              height: h * 0.85,
              background: i === 5 ? `linear-gradient(to top, #C2410C, ${ACCENT} 55%, #FB923C)` : 'linear-gradient(to top, #F6DCCD, #FBE9DF)',
              originY: 1,
              scaleY: reduceMotion ? 1 : Math.max(15, h - BAR_SWING) / h,
            }}
            animate={reduceMotion ? undefined : { scaleY: Math.min(100, h + BAR_SWING) / h }}
            transition={{
              duration: BAR_CYCLE_SECONDS[i] / 2,
              ease: [0.37, 0, 0.63, 1],
              repeat: Infinity,
              repeatType: 'mirror',
              delay: i * 0.2,
            }}
          />
          <span className={`text-[9px] font-mono ${i === 5 ? 'font-bold text-zu-ink' : 'text-zu-ink-3'}`}>{BAR_DAYS[i]}</span>
        </div>
      ))}
      </div>
    </div>
  );
}

// Aviso de "novo pedido" que entra e sai sobre o canto do mini painel.
function NewOrderToast() {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      aria-hidden="true"
      className="absolute z-10 -bottom-5 left-3 sm:-left-6 flex items-center gap-3 rounded-xl bg-white text-zu-ink pl-2.5 pr-4 py-2.5 shadow-[0_16px_36px_rgba(40,15,5,0.28)] border border-zu-line-light"
      initial={{ opacity: 0, y: 12 }}
      animate={reduceMotion ? { opacity: 1, y: 0 } : { opacity: [0, 1, 1, 0], y: [12, 0, 0, 12] }}
      transition={reduceMotion ? { delay: 1 } : { duration: 8, times: [0, 0.06, 0.94, 1], repeat: Infinity, repeatDelay: 1, delay: 1.2 }}
    >
      <span className="w-9 h-9 rounded-lg flex items-center justify-center text-white" style={{ background: ACCENT }}>
        <Bell className="w-4 h-4" />
      </span>
      <span className="leading-tight">
        <span className="block text-[12px] font-extrabold">Novo pedido #42</span>
        <span className="block text-[11px] text-zu-ink-3">Combo Sashimi · R$ 86,90</span>
      </span>
    </motion.div>
  );
}

export default function LandingPages() {
  const { setPublicView, enterDemoMode } = useApp();

  const handleEnterDemo = () => {
    sessionStorage.setItem('just_entered_from_plans', 'true');
    enterDemoMode();
  };
  const handleGoToLogin = () => setPublicView('login');
  const handleGoToTrial = () => setPublicView('trial');

  // Menu do topo: no computador os links ficam lado a lado; no celular e no
  // tablet ficam no menu ☰, junto com o Login.
  const [menuOpen, setMenuOpen] = React.useState(false);
  const navLinks = [
    { label: 'Recursos', href: '#recursos' },
    { label: 'Preços', href: '#precos' },
    { label: 'Perguntas', href: '#faq' },
  ];
  const [scrolled, setScrolled] = React.useState(false);
  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  React.useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const plan = {
    name: 'Plano Profissional',
    desc: 'Ideal para temakerias, restaurantes japoneses e deliveries de sushi.',
    priceMonthly: 127,
    features: [
      'Cardápio Customizável (Branding)',
      'Produtos Ilimitados',
      'Painel Operacional Avançado (Kanban)',
      'Cupons de Desconto Dinâmicos',
      'Estúdio IA (Redação de Pratos)',
      'Relatórios de Faturamento',
      'Suporte WhatsApp 24h',
    ],
    cta: 'Experimente 7 dias Grátis',
  };

  const faqs = [
    {
      question: 'Posso testar o Zushy antes de pagar alguma coisa?',
      answer: 'Pode. Você tem 7 dias para montar o seu cardápio e ver o painel funcionando com o seu restaurante. Para começar, você informa o cartão, mas nada é cobrado durante o teste. Se não cancelar até o fim dos 7 dias, a assinatura de R$ 127/mês é cobrada automaticamente.'
    },
    {
      question: 'Vou conseguir saber de verdade quanto o meu sushi está vendendo?',
      answer: 'Sim. O painel mostra o faturamento do dia, o ticket médio e os pedidos em andamento, tudo em tempo real. Os relatórios mostram a evolução da semana, então você enxerga o que funciona e deixa de decidir no achismo.'
    },
    {
      question: 'Sou do ramo da comida, não de tecnologia. Vou me perder?',
      answer: 'Não. Você cadastra os seus pratos, coloca a sua marca no cardápio e acompanha os pedidos num painel simples. O Estúdio IA escreve as descrições dos pratos e combos por você, e o suporte atende pelo WhatsApp se surgir qualquer dúvida.'
    },
    {
      question: 'E se eu quiser parar de usar?',
      answer: 'Você cancela quando quiser, direto pelo painel, sem multa e sem fidelidade. Se cancelar durante os 7 dias de teste, nada é cobrado.'
    },
    {
      question: 'Tem vídeo tutorial para aprender a usar?',
      answer: 'Tem. Dentro do painel há uma aba de vídeos tutoriais que mostra, passo a passo, como usar cada parte do Zushy. Ela fica disponível assim que você ativa a sua conta. E se ficar com qualquer dúvida, é só chamar a gente no WhatsApp.'
    }
  ];

  const highlights = [
    {
      title: 'Copywriter IA Integrado',
      text: 'Crie descrições altamente persuasivas para seus pratos e combos de sushi. A inteligência artificial estuda seus ingredientes e gera textos atraentes instantaneamente.',
      icon: (
        <>
          <path d="M20 8l3.5 9.5L33 21l-9.5 3.5L20 34l-3.5-9.5L7 21l9.5-3.5z" />
          <path d="M36 28l1.8 4.2L42 34l-4.2 1.8L36 40l-1.8-4.2L30 34l4.2-1.8z" />
        </>
      ),
    },
    {
      title: 'Pedidos pelo WhatsApp',
      text: 'O cliente monta o pedido no cardápio e envia direto para o seu WhatsApp, já organizado.',
      icon: (
        <>
          <path d="M8 40l2.6-8A15 15 0 1 1 16 37.4z" />
          <path d="M18 22c1 4 4 7 8 8" />
        </>
      ),
    },
    {
      title: 'Relatórios de Faturamento',
      text: 'Saiba de verdade quanto o seu sushi está vendendo.',
      icon: (
        <>
          <path d="M6 40V8" />
          <path d="M6 40h36" />
          <path d="M12 32l9-10 7 6 12-16" />
        </>
      ),
    },
    {
      title: 'Cupons de Desconto Dinâmicos',
      text: 'Crie promoções e acompanhe o resultado.',
      icon: (
        <>
          <path d="M8 12l16-6 16 6v14l-16 16L8 26z" />
          <path d="M18 22h.01M30 22h.01M20 30c2.5 2 5.5 2 8 0" />
        </>
      ),
    },
  ];

  const reveal = {
    initial: { opacity: 0, y: 24 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: '-60px' },
    transition: { duration: 0.6, ease: [0.21, 0.47, 0.32, 0.98] as const },
  };

  return (
    <div className="zu-public flex-1 bg-zu-cream font-public text-zu-ink overflow-x-clip" id="sushi-landing-page">
      {/* BARRA DO TOPO: fixa ao rolar, com todas as opções; encolhe depois do início da página. */}
      <header
        className={`sticky top-0 z-50 text-white backdrop-blur-md border-b transition-[background-color,box-shadow] duration-300 ${
          scrolled ? 'bg-zu-dark/95 border-white/10 shadow-[0_8px_24px_rgba(0,0,0,0.25)]' : 'bg-zu-dark border-white/5'
        }`}
      >
        <div className={`relative max-w-[1120px] mx-auto px-6 flex items-center justify-between gap-3 transition-[height] duration-300 ${scrolled ? 'h-16' : 'h-[76px]'}`}>
            <a href="#topo" className="flex items-center gap-2.5 min-h-11 text-xl font-extrabold tracking-[-0.02em]">
              <ZushyLogo size={36} className="rounded-[9px]" />
              <span>Zu<span className="text-zu-accent-hi">shy</span></span>
            </a>

            <nav aria-label="Menu principal" className="hidden lg:flex items-center gap-1 text-sm font-bold">
              {navLinks.map((l) => (
                <a key={l.href} href={l.href} className="min-h-11 flex items-center px-4 rounded-lg text-white/85 hover:text-white hover:bg-white/5 transition-colors">
                  {l.label}
                </a>
              ))}
            </nav>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGoToLogin}
                className="hidden lg:flex min-h-11 items-center px-4 rounded-lg text-sm font-bold text-white/85 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                Login
              </button>
              <button
                type="button"
                onClick={handleGoToTrial}
                className="zu-btn-primary min-h-11 flex items-center gap-1.5 px-4 sm:px-5 !rounded-[10px] text-sm cursor-pointer"
              >
                7 dias grátis
                <ChevronRight className="w-4 h-4 hidden sm:block" />
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
                aria-expanded={menuOpen}
                aria-controls="landing-mobile-menu"
                className="lg:hidden w-11 h-11 flex items-center justify-center rounded-[10px] border border-white/20 hover:bg-white/10 transition-colors cursor-pointer"
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>

            {menuOpen && (
              <nav
                id="landing-mobile-menu"
                aria-label="Menu principal"
                className="lg:hidden absolute right-6 left-6 top-full mt-2 z-30 rounded-2xl bg-zu-dark border border-white/10 text-zu-cream shadow-2xl shadow-black/40 overflow-hidden"
              >
                <ul className="py-2">
                  {navLinks.map((l) => (
                    <li key={l.href}>
                      <a
                        href={l.href}
                        onClick={() => setMenuOpen(false)}
                        className="block px-5 py-3.5 text-base font-bold hover:text-zu-accent-hi transition-colors"
                      >
                        {l.label}
                      </a>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); handleGoToLogin(); }}
                      className="w-full text-left px-5 py-3.5 text-base font-bold hover:text-zu-accent-hi transition-colors cursor-pointer"
                    >
                      Login
                    </button>
                  </li>
                </ul>
              </nav>
            )}
        </div>
      </header>

      {/* HERO */}
      <section id="topo" className="relative text-white px-6 pb-44 sm:pb-56 lg:pb-60" style={{ background: ACCENT }}>
        <Seigaiha fill={ACCENT} />
        <div className="relative z-10 max-w-[1120px] mx-auto">
          {/* Espaços e tamanhos de letra seguem o hero do site anterior
              (título 60px em duas linhas, texto 16px, botões compactos). */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center pt-12 sm:pt-16 lg:pt-20">
            <motion.div
              initial={{ opacity: 0, x: -40 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.7, ease: [0.21, 0.47, 0.32, 0.98] }}
              className="lg:col-span-7 min-w-0 space-y-6"
            >
              <h1 className="text-4xl sm:text-5xl lg:text-[56px] leading-[1.1] font-extrabold tracking-[-0.03em]">
                Seu cardápio à altura das suas <span className="text-zu-ink">vendas</span>.
              </h1>
              <p className="text-base leading-relaxed max-w-xl text-white/90">
                O Zushy transforma seu cardápio em uma experiência digital completa e te entrega um dashboard de vendas em tempo real.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleGoToTrial}
                  className="min-h-12 px-6 rounded-[10px] bg-zu-ink text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-black/20 hover:bg-black hover:scale-[1.03] transition-all cursor-pointer"
                >
                  Experimente 7 dias Grátis
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleEnterDemo}
                  className="min-h-12 px-6 rounded-[10px] border-2 border-white bg-white/10 text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-white/20 hover:scale-[1.03] transition-all cursor-pointer"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  Ver painel
                </button>
              </div>
            </motion.div>

            {/* Mini painel: o quadro inteiro abre o painel de demonstração. */}
            <motion.div
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.8, delay: 0.15, ease: [0.21, 0.47, 0.32, 0.98] }}
              className="lg:col-span-5 min-w-0 relative"
            >
              <div
                role="button"
                tabIndex={0}
                aria-label="Abrir o painel de demonstração"
                title="Abrir o painel de demonstração"
                onClick={handleEnterDemo}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleEnterDemo();
                  }
                }}
                className="bg-white/15 p-2.5 rounded-2xl border border-white/30 shadow-[0_24px_56px_rgba(40,15,5,0.35)] backdrop-blur-sm cursor-pointer transition-transform duration-200 hover:-translate-y-1"
              >
                <div className="bg-white px-4 py-2.5 rounded-xl flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: ACCENT }} />
                    <span className="text-[10px] font-mono text-zu-ink-3 ml-2 truncate">zushy.com/dashboard</span>
                  </div>
                </div>
                <div className="bg-white text-zu-ink p-4 sm:p-5 rounded-xl space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-extrabold tracking-[-0.01em]">Visão geral</span>
                    <span className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-[#14733A] bg-[#E8F6EE] px-2 py-1 rounded-full">
                      <span className="relative flex w-1.5 h-1.5">
                        <span className="absolute inset-0 rounded-full bg-[#1FAA59] animate-ping opacity-75" />
                        <span className="relative w-1.5 h-1.5 rounded-full bg-[#1FAA59]" />
                      </span>
                      HOJE · AO VIVO
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-zu-cream p-3 sm:p-3.5 rounded-xl border border-zu-line-light">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-md bg-[#FDEBDD] flex items-center justify-center" style={{ color: ACCENT }}>
                          <Wallet className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-[9px] sm:text-[10px] font-mono uppercase text-zu-ink-3 font-bold truncate">Faturamento</span>
                      </div>
                      <p className="text-lg sm:text-xl font-extrabold mt-2 tracking-[-0.02em]">R$ 2.480,00</p>
                      <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold text-[#14733A]">
                        <TrendingUp className="w-3 h-3" /> 18% vs ontem
                      </span>
                    </div>
                    <div className="bg-zu-cream p-3 sm:p-3.5 rounded-xl border border-zu-line-light">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-md bg-[#FDEBDD] flex items-center justify-center" style={{ color: ACCENT }}>
                          <ShoppingBag className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-[9px] sm:text-[10px] font-mono uppercase text-zu-ink-3 font-bold truncate">Pedidos</span>
                      </div>
                      <p className="text-lg sm:text-xl font-extrabold mt-2 tracking-[-0.02em]">14</p>
                      <span className="inline-block mt-1 text-[10px] font-bold" style={{ color: ACCENT }}>em preparo agora</span>
                    </div>
                  </div>
                  <div className="bg-zu-cream p-3.5 sm:p-4 rounded-xl border border-zu-line-light">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-xs font-bold">Faturamento da semana</span>
                      <span className="text-sm font-extrabold tracking-[-0.01em]">R$ 14.320</span>
                    </div>
                    <LiveRevenueBars />
                  </div>
                </div>
              </div>
              <NewOrderToast />
            </motion.div>
          </div>
        </div>

        {/* Curva inferior e travessa de sushi sobre ela */}
        <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className="absolute left-0 -bottom-px w-full h-[70px] sm:h-[110px] block" aria-hidden="true">
          <path d="M0 120V70C240 10 480 0 720 30S1200 110 1440 40V120Z" fill="#FBF7F3" />
        </svg>
        <img
          {...photo('travessa')}
          sizes="300px"
          alt="Travessa de sushi variado com nigiris e makis"
          width={300}
          height={300}
          className="absolute z-20 rounded-full object-cover shadow-[0_24px_40px_rgba(40,15,5,0.4)] w-[170px] h-[170px] left-6 -bottom-12 sm:w-[240px] sm:h-[240px] lg:w-[300px] lg:h-[300px] lg:left-[calc(50%-560px)] lg:-bottom-[70px]"
        />
      </section>

      {/* RECURSOS */}
      <section id="recursos" className="px-6 pt-24 sm:pt-32 pb-16 sm:pb-20 scroll-mt-16">
        <div className="max-w-[1120px] mx-auto">
          <motion.div {...reveal} className="text-center">
            <span className="text-xs font-bold tracking-[0.14em]" style={{ color: ACCENT }}>RECURSOS PREMIUM</span>
            <h2 className="mt-3 mx-auto text-[34px] sm:text-[44px] leading-[1.1] font-extrabold tracking-[-0.03em] max-w-[700px] text-balance">
              Tudo o que seu negócio precisa para crescer
            </h2>
            <p className="mt-4 mx-auto text-[17px] sm:text-lg leading-[1.6] text-zu-ink-2 max-w-[520px]">
              Ferramentas desenhadas com foco em conversão e velocidade de atendimento.
            </p>
          </motion.div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-5 mt-12">
            {[
              { img: photo('salmao'), alt: 'Rolls de salmão com microverdes sobre ardósia', title: 'Painel Operacional', text: 'Acompanhe cada pedido da cozinha até a entrega, em um painel simples e em tempo real.' },
              { img: photo('maki'), alt: 'Makis de salmão e pepino sobre tábua de bambu', title: 'Cardápio Digital Customizável', text: 'Seu cardápio com a sua marca e produtos ilimitados, pronto para receber pedidos.' },
            ].map((card, i) => (
              <motion.div
                key={card.title}
                {...reveal}
                transition={{ ...reveal.transition, delay: i * 0.1 }}
                className="relative overflow-hidden rounded-2xl text-white p-8 sm:p-10 min-h-[300px] sm:min-h-[340px] flex flex-col justify-end"
              >
                <img {...card.img} sizes="(min-width: 768px) 560px, 100vw" alt={card.alt} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(20,13,10,.94) 30%, rgba(20,13,10,.1) 85%)' }} />
                <h3 className="relative text-2xl sm:text-[28px] leading-[1.15] font-extrabold tracking-[-0.02em]">{card.title}</h3>
                <p className="relative mt-3 text-base leading-[1.65] text-[#F1E6E0]">{card.text}</p>
              </motion.div>
            ))}
          </div>

          <div className="text-center mt-8">
            <a href="#precos" className="inline-flex items-center min-h-12 px-7 rounded-[10px] bg-zu-ink text-white text-[15px] font-bold hover:bg-black transition-colors">
              Ver planos
            </a>
          </div>
        </div>
      </section>

      <section className="px-6 pb-20 sm:pb-24">
        <div className="max-w-[1120px] mx-auto grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-10 text-center">
          {highlights.map((h, i) => (
            <motion.div key={h.title} {...reveal} transition={{ ...reveal.transition, delay: i * 0.08 }}>
              <svg width="56" height="56" viewBox="0 0 48 48" fill="none" stroke="#1C120E" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto">
                {h.icon}
              </svg>
              <h3 className="font-extrabold text-[17px] mt-3.5">{h.title}</h3>
              <p className="mt-1.5 mx-auto text-[15px] leading-[1.55] text-zu-ink-2 max-w-[260px]">{h.text}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* BANNER 7 DIAS */}
      <section className="relative overflow-hidden text-white px-6 py-16 sm:py-20" style={{ background: ACCENT }}>
        <Seigaiha fill={ACCENT} />
        <div className="relative z-10 max-w-[1120px] mx-auto flex flex-wrap items-center gap-10 sm:gap-14">
          <motion.div {...reveal} className="flex-[1_1_420px] min-w-0">
            <h2 className="text-[56px] sm:text-[84px] leading-none font-extrabold tracking-[-0.04em]">7 dias grátis</h2>
            <p className="mt-5 text-[17px] sm:text-[19px] leading-[1.6] max-w-[440px]">Teste o Zushy no seu restaurante antes de pagar qualquer coisa.</p>
            <button
              type="button"
              onClick={handleGoToTrial}
              className="mt-7 inline-flex items-center min-h-[52px] px-7 rounded-[10px] bg-white text-zu-ink text-base font-bold hover:bg-zu-cream transition-colors cursor-pointer"
            >
              Experimente agora
            </button>
          </motion.div>
          <motion.img
            {...reveal}
            {...photo('california')}
            sizes="(min-width: 768px) 460px, 100vw"
            alt="Uramakis com ovas de peixe voador numa travessa de madeira"
            loading="lazy"
            className="flex-[1_1_320px] min-w-0 max-w-[460px] aspect-square object-cover rounded-[20px] shadow-[0_24px_50px_rgba(40,15,5,0.4)]"
          />
        </div>
      </section>

      {/* PREÇOS */}
      <section id="precos" className="px-6 py-20 sm:py-24 scroll-mt-16">
        <div className="max-w-[1120px] mx-auto text-center">
          <motion.div {...reveal}>
            <span className="text-xs font-bold tracking-[0.14em]" style={{ color: ACCENT }}>PLANOS E PREÇOS</span>
            <h2 className="mt-3 mx-auto text-[34px] sm:text-[44px] leading-[1.1] font-extrabold tracking-[-0.03em] max-w-[620px] text-balance">
              Investimento transparente e sem surpresas
            </h2>
          </motion.div>
          <motion.div
            {...reveal}
            className="max-w-[480px] mx-auto mt-10 bg-white border border-zu-line-light rounded-2xl p-7 sm:p-9 text-left shadow-[0_16px_40px_rgba(60,30,15,0.08)]"
          >
            <h3 className="text-base font-extrabold">{plan.name}</h3>
            <p className="mt-1.5 text-[15px] leading-[1.5] text-zu-ink-2">{plan.desc}</p>
            <div className="flex items-baseline gap-1.5 mt-5">
              <span className="text-xl font-bold">R$</span>
              <span className="text-[64px] leading-none font-extrabold tracking-[-0.04em]">{plan.priceMonthly}</span>
              <span className="text-base text-zu-ink-3">/mês</span>
            </div>
            <ul className="mt-6 pt-6 border-t border-[#F0E7E1] flex flex-col gap-3 text-[15px]">
              {plan.features.map((f) => (
                <li key={f} className="flex items-center gap-2.5">
                  <Check className="w-[18px] h-[18px] shrink-0" strokeWidth={2.6} style={{ color: ACCENT }} aria-hidden="true" />
                  {f}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={handleGoToTrial}
              className="mt-7 w-full min-h-[52px] rounded-[10px] text-white text-base font-bold hover:brightness-110 transition cursor-pointer"
              style={{ background: ACCENT }}
            >
              {plan.cta}
            </button>
          </motion.div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="px-6 pb-24 sm:pb-28 scroll-mt-16">
        <div className="max-w-[760px] mx-auto">
          <motion.h2 {...reveal} className="text-[34px] sm:text-[44px] leading-[1.1] font-extrabold tracking-[-0.03em] text-center">
            Perguntas Frequentes
          </motion.h2>
          <div className="mt-8 border-t border-[#E5D9D1]">
            {faqs.map((faq) => (
              <details key={faq.question} name="landing-faq" className="group border-b border-[#E5D9D1]">
                <summary className="flex items-center justify-between gap-4 py-5 sm:py-[22px] cursor-pointer list-none [&::-webkit-details-marker]:hidden text-base sm:text-lg font-semibold">
                  {faq.question}
                  <Plus className="w-5 h-5 shrink-0 text-zu-ink-3 transition-transform group-open:rotate-45" aria-hidden="true" />
                </summary>
                <p className="pb-5 sm:pb-6 pr-9 text-[15px] sm:text-base leading-[1.65] text-zu-ink-2">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="relative overflow-hidden bg-zu-ink text-white px-6 py-20 sm:py-24 text-center">
        <Seigaiha fill="#1C120E" opacity={0.07} />
        <img
          {...photo('california')}
          sizes="190px"
          alt=""
          loading="lazy"
          className="hidden xl:block absolute left-[calc(50%-600px)] top-1/2 -translate-y-1/2 w-[190px] h-[190px] rounded-full object-cover shadow-[0_18px_40px_rgba(0,0,0,0.5)]"
        />
        <img
          {...photo('maki')}
          sizes="190px"
          alt=""
          loading="lazy"
          className="hidden xl:block absolute right-[calc(50%-600px)] top-1/2 -translate-y-1/2 w-[190px] h-[190px] rounded-full object-cover shadow-[0_18px_40px_rgba(0,0,0,0.5)]"
        />
        <motion.div {...reveal} className="relative z-10 max-w-[720px] mx-auto">
          <h2 className="text-[40px] sm:text-[56px] leading-[1.05] font-extrabold tracking-[-0.03em] text-balance">Comece seus 7 dias grátis</h2>
          <p className="mt-5 mx-auto text-[17px] sm:text-lg leading-[1.6] max-w-[520px] text-[#E6D9D2]">
            Coloque seu cardápio digital no ar e acompanhe suas vendas em tempo real.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-3 mt-9">
            <button
              type="button"
              onClick={handleGoToTrial}
              className="min-h-14 px-8 rounded-[10px] bg-zu-accent-hi text-zu-dark text-base font-extrabold hover:brightness-110 transition cursor-pointer"
            >
              Experimente 7 dias Grátis
            </button>
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-11 flex items-center text-base font-bold hover:text-zu-accent-hi transition-colors"
            >
              Falar no WhatsApp →
            </a>
          </div>
        </motion.div>
      </section>

      {/* RODAPÉ */}
      <footer id="contato" className="relative bg-zu-dark text-[#E6D9D2] px-6 pt-[76px] pb-6">
        <Seigaiha fill="#140D0A" stroke="#F0682A" opacity={0.55} className="absolute left-0 top-0 w-full h-7" />
        <div className="max-w-[1120px] mx-auto">
          <div className="flex flex-wrap gap-x-16 gap-y-10 justify-between">
            <div className="flex-[1_1_280px] min-w-0 max-w-[340px]">
              <a href="#topo" className="flex items-center gap-3 text-2xl font-extrabold text-white tracking-[-0.02em]">
                <ZushyLogo size={44} className="rounded-[11px]" />
                Zushy
              </a>
              <p className="mt-3 text-[15px] leading-[1.65] text-zu-muted">Cardápio digital e controle de vendas para restaurantes de sushi.</p>
            </div>
            <nav aria-label="Navegação do rodapé" className="flex-[0_1_180px]">
              <h2 className="text-sm font-bold text-white">Navegação</h2>
              <div className="flex flex-col mt-1.5 text-[15px]">
                <a href="#recursos" className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">Recursos</a>
                <a href="#precos" className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">Preços</a>
                <a href="#faq" className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">Perguntas frequentes</a>
              </div>
            </nav>
            <div className="flex-[0_1_260px]">
              <h2 className="text-sm font-bold text-white">Contato</h2>
              <div className="flex flex-col mt-1.5 text-[15px]">
                <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">WhatsApp</a>
                <a href="mailto:zushy.br@gmail.com" className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">zushy.br@gmail.com</a>
                <a href="https://www.instagram.com/zushy.br/" target="_blank" rel="noopener noreferrer" className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">Instagram</a>
                <address className="not-italic py-2.5 text-zu-muted leading-relaxed">
                  Rua Ivaí, 111<br />
                  Califórnia - PR
                </address>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 mt-10 pt-3 border-t border-[#2F211A] text-[13px] text-[#B8A59B]">
            <div className="py-2.5 space-y-1">
              <p>© 2026 Zushy. Todos os direitos reservados.</p>
              <p>José Gabriel Vágula Gomes Voltarelli, CPF 102.519.429-29</p>
            </div>
            <div className="flex flex-wrap gap-x-6">
              <a href="/termos" onClick={(e) => { e.preventDefault(); setPublicView('terms'); }} className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">Termos de Uso</a>
              <a href="/privacidade" onClick={(e) => { e.preventDefault(); setPublicView('privacy'); }} className="min-h-11 flex items-center hover:text-zu-accent-hi transition-colors">Política de Privacidade</a>
            </div>
          </div>
        </div>
      </footer>

      <WhatsAppFloatingButton />
    </div>
  );
}
