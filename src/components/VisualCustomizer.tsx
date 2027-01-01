import React, { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { compressImage } from '../utils/imageUtils';
import { safeNumber, formatCurrency, getUnitPrice, getStrikePrice } from '../utils/formatters';
import {
  Palette,
  Smartphone,
  Upload,
  Check,
  Layout,
  Compass,
  Eye,
  Globe,
  Sliders,
  Sparkles,
  MapPin,
  Truck,
  Copy,
  ExternalLink,
  Edit2,
  Clock,
  Power,
  Loader2,
  Flame,
  Fish,
  Beef,
  Coffee,
  Wine,
  IceCream,
  Tag,
  Star,
  Heart,
  Utensils,
  ShoppingCart,
  Search,
  ChevronRight
} from 'lucide-react';
import { checkIsStoreOpen } from '../utils/storeStatus';
import { cleanMenuSlugInput, normalizeMenuSlug, publicMenuUrl, suggestMenuSlug, type MenuSlugResult } from '../lib/menuSlug';

export default function VisualCustomizer() {
  const { visualConfig, setVisualConfig, saveMenuSlug, menuLinkUnconfirmed, currentPlan, categories, products, isDemoMode } = useApp();

  const [establishmentName, setEstablishmentName] = useState(visualConfig.establishmentName);
  const [menuDescription, setMenuDescription] = useState(visualConfig.menuDescription || '');
  const [phone, setPhone] = useState(visualConfig.phone);
  const [address, setAddress] = useState(visualConfig.address);
  const [pixKeyType, setPixKeyType] = useState(visualConfig.pixKeyType || '');
  const [pixPayeeName, setPixPayeeName] = useState(visualConfig.pixPayeeName || '');
  const [pixKey, setPixKey] = useState(visualConfig.pixKey || '');
  const [deliveryFee, setDeliveryFee] = useState(visualConfig.deliveryFee.toString());
  const [primaryColor, setPrimaryColor] = useState(visualConfig.primaryColor);
  const [fontFamily, setFontFamily] = useState(visualConfig.fontFamily);
  const [themeMode, setThemeMode] = useState(visualConfig.themeMode);
  const [logoUrl, setLogoUrl] = useState(visualConfig.logoUrl);
  const [bannerUrl, setBannerUrl] = useState(visualConfig.bannerUrl);
  const [menuSlug, setMenuSlug] = useState(visualConfig.menuSlug);
  const [linkError, setLinkError] = useState('');
  const [isSavingLink, setIsSavingLink] = useState(false);
  const linkInputRef = useRef<HTMLInputElement>(null);
  // Copiar, Testar and "Ativo" are about the saved link, never about text
  // still being typed.
  const savedSlug = visualConfig.menuSlug;
  const isLinkSaved = !menuLinkUnconfirmed && savedSlug !== '' && menuSlug === savedSlug;
  const menuUrl = publicMenuUrl(savedSlug);
  const suggestedSlug = suggestMenuSlug(establishmentName || '');
  const [categoryStyle, setCategoryStyle] = useState<'default' | 'komy'>(visualConfig.categoryStyle || 'default');
  const [previewActiveCategoryId, setPreviewActiveCategoryId] = useState<string>(categories[0]?.id || 'all');

  // Drives the phone preview below live, off the unsaved `themeMode` state
  // (not visualConfig.themeMode) so flipping the dropdown updates the mockup
  // immediately — same light/dark rules as PublicMenuPage's home screen.
  const isLight = themeMode === 'light';
  const tPrev = (dark: string, light: string) => (isLight ? light : dark);

  const renderPreviewCatIcon = (iconName: string = '') => {
    const className = "w-2.5 h-2.5";
    switch ((iconName || '').toLowerCase()) {
      case 'flame': return <Flame className={`${className} text-[#FF6A00]`} />;
      case 'fish': return <Fish className={`${className} text-cyan-400`} />;
      case 'beef': return <Beef className={`${className} text-red-400`} />;
      case 'coffee': return <Coffee className={`${className} text-amber-600`} />;
      case 'wine': return <Wine className={`${className} text-purple-400`} />;
      case 'icecream':
      case 'ice-cream': return <IceCream className={`${className} text-pink-400`} />;
      case 'tag': return <Tag className={`${className} text-emerald-400`} />;
      case 'star': return <Star className={`${className} text-yellow-400`} />;
      case 'heart': return <Heart className={`${className} text-rose-400`} />;
      case 'sparkles': return <Sparkles className={`${className} text-[#FB923C]`} />;
      case 'utensils': return <Utensils className={`${className} text-amber-400`} />;
    }
    // A real emoji picked from the category icon picker — render as text.
    if (iconName) {
      return <span className="text-[8px] leading-none">{iconName}</span>;
    }
    return <Sparkles className={`${className} text-[#FB923C]`} />;
  };
  const [copied, setCopied] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);

  // Horário de Atendimento e Status
  const [openingTime, setOpeningTime] = useState(visualConfig.openingTime || '18:00');
  const [closingTime, setClosingTime] = useState(visualConfig.closingTime || '23:30');
  const [openingDays, setOpeningDays] = useState(visualConfig.openingDays || 'Segunda a Domingo');
  const [operatingDaysList, setOperatingDaysList] = useState<string[]>(
    visualConfig.operatingDaysList || ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab']
  );
  const [deliveryTime, setDeliveryTime] = useState(visualConfig.deliveryTime || '30-45 min');
  const [isStoreOpenManual, setIsStoreOpenManual] = useState(visualConfig.isStoreOpenManual ?? true);

  const ALL_WEEK_DAYS = [
    { code: 'dom', label: 'Dom', fullName: 'Domingo' },
    { code: 'seg', label: 'Seg', fullName: 'Segunda' },
    { code: 'ter', label: 'Ter', fullName: 'Terça' },
    { code: 'qua', label: 'Qua', fullName: 'Quarta' },
    { code: 'qui', label: 'Qui', fullName: 'Quinta' },
    { code: 'sex', label: 'Sex', fullName: 'Sexta' },
    { code: 'sab', label: 'Sáb', fullName: 'Sábado' },
  ];

  const toggleDay = (code: string) => {
    let updated: string[];
    if (operatingDaysList.includes(code)) {
      updated = operatingDaysList.filter(d => d !== code);
    } else {
      updated = [...operatingDaysList, code];
    }
    setOperatingDaysList(updated);

    if (updated.length === 7) {
      setOpeningDays("Segunda a Domingo");
    } else if (updated.length === 0) {
      setOpeningDays("Fechado todos os dias");
    } else {
      const activeLabels = ALL_WEEK_DAYS
        .filter(d => updated.includes(d.code))
        .map(d => d.label);
      setOpeningDays(activeLabels.join(', '));
    }
  };

  const isCurrentlyOpen = checkIsStoreOpen({
    ...visualConfig,
    openingTime,
    closingTime,
    operatingDaysList,
    autoStatusByTime: true,
    isStoreOpenManual
  });

  const colors = [
    { value: '#F97316', name: 'Laranja Sushi (Principal)', bg: 'bg-[#F97316]' },
    { value: '#C2410C', name: 'Laranja Vulcano', bg: 'bg-[#C2410C]' },
    { value: '#FB923C', name: 'Laranja Destaque Soft', bg: 'bg-[#FB923C]' },
    { value: '#EA580C', name: 'Laranja Teriyaki', bg: 'bg-[#EA580C]' },
  ];

  const [saveSuccess, setSaveSuccess] = useState(false);

  const handleCopyLink = () => {
    if (!isLinkSaved) return;
    navigator.clipboard.writeText(menuUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // The link is saved apart from the rest: a missing or refused one never
  // holds back the other changes, and the previous link keeps working.
  const saveLink = async (): Promise<string> => {
    if (isLinkSaved) return '';
    const keeps = (current: string) => (current ? ` O link atual (?menu=${current}) continua valendo.` : '');
    const stillValid = menuLinkUnconfirmed ? '' : keeps(savedSlug);
    const slug = normalizeMenuSlug(menuSlug);
    if (!slug) return `Escreva o link do cardápio, só com letras e números. Exemplo: ${suggestedSlug || 'nome-da-sua-loja'}.${stillValid}`;
    const result: MenuSlugResult = slug === savedSlug && !menuLinkUnconfirmed ? { status: 'saved' } : await saveMenuSlug(slug);
    switch (result.status) {
      case 'saved':
        setMenuSlug(slug);
        return '';
      case 'taken':
        return `O link "${slug}" já é usado por outro restaurante. Escolha outro.${stillValid}`;
      case 'unconfirmed':
        return 'Não deu para confirmar se o link foi salvo. Confira a internet e salve de novo antes de divulgar o link.';
      case 'failed':
        return `Não foi possível salvar o link agora. Confira a internet e salve de novo.${result.current === undefined ? stillValid : keeps(result.current)}`;
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemoMode || isSavingLink) return;
    try {
      // Merges onto prev instead of replacing the whole object — this form
      // never touches loyaltyConfig/printingConfig/autoKitConfig, and a
      // plain object literal here would silently wipe them (e.g. undoing a
      // printer's lowPowerMode/printLogo settings) the next time someone
      // saves an unrelated change on this screen.
      setVisualConfig(prev => ({
        ...prev,
        establishmentName: establishmentName || 'Sushi & Temaki',
        menuDescription: menuDescription || '',
        phone: phone || '',
        address: address || '',
        pixKeyType: pixKeyType || '',
        pixPayeeName: pixPayeeName || '',
        pixKey: pixKey.trim(),
        deliveryFee: parseFloat(deliveryFee) || 0,
        deliveryTime: deliveryTime || '30-45 min',
        primaryColor: primaryColor || '#F97316',
        fontFamily: fontFamily || 'sans',
        themeMode: themeMode || 'dark',
        logoUrl: logoUrl || '',
        bannerUrl: bannerUrl || '',
        categoryStyle,
        openingTime,
        closingTime,
        openingDays,
        operatingDaysList,
        autoStatusByTime: true,
        isStoreOpenManual
      }));
      setSaveSuccess(false);
      setLinkError('');
      setIsSavingLink(true);
      const problem = await saveLink();
      setLinkError(problem);
      if (problem) {
        linkInputRef.current?.focus();
        return;
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err) {
      console.error('Erro ao salvar configurações visuais:', err);
    } finally {
      setIsSavingLink(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-[#0C0A08] font-sans text-slate-100" id="sushi-visual-customizer">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <span className="text-xs font-mono font-semibold text-[#FB923C] uppercase tracking-widest">Branding do Delivery</span>
          <h2 className="text-3xl font-display font-extrabold text-[#F5F0EA] tracking-tight mt-1">Personalização Visual</h2>
          <p className="text-sm text-[#A8A29A] mt-1">Molde as cores, imagens de cabeçalho, logotipo e as fontes do seu cardápio público digital.</p>
        </div>

        <div className="flex items-center gap-2 bg-[#141210] px-3.5 py-2 rounded-xl border border-[#2A211A] shadow-xs text-xs font-mono font-bold text-slate-300 self-start">
          <Smartphone className="w-4.5 h-4.5 text-[#FB923C]" />
          <span>Layout Mobile Ativo</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Settings Panel */}
        <form onSubmit={handleSave} className="lg:col-span-7 bg-[#141210] p-4 sm:p-7 rounded-2xl border border-[#2A211A] shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2A211A] pb-4 mb-4">
            <h3 className="text-base font-display font-extrabold text-[#F5F0EA] flex items-center gap-2">
              <Sliders className="text-[#FB923C] w-5 h-5" />
              Configuração da Marca
            </h3>
            {!isDemoMode && (
              <button
                type="submit"
                disabled={isSavingLink}
                className="px-5 py-2.5 btn-sushi-primary text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer w-full sm:w-auto flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>{isSavingLink ? 'Salvando...' : 'Salvar Alterações'}</span>
              </button>
            )}
          </div>

          {/* Link do Cardápio Digital — not shown in the demo: there is no real
              account/domain behind it there, so the link would never resolve. */}
          {!isDemoMode && (
            <div className="bg-[#181512] p-4 rounded-xl border border-[#2A211A] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#F5F0EA] flex items-center gap-1.5 uppercase tracking-wider">
                  <Globe className="w-4 h-4 text-[#FB923C]" /> Link do Cardápio Online
                </span>
                <span className={`text-[10px] border px-2 py-0.5 rounded-full font-bold font-mono shrink-0 ${
                  isLinkSaved ? 'bg-[#1F1209] text-[#FB923C] border-[#4A2A10]' : 'bg-[#0C0A08] text-[#A8A29A] border-[#2A211A]'
                }`}>
                  {isLinkSaved ? 'Ativo' : menuLinkUnconfirmed ? 'Não confirmado' : savedSlug || menuSlug ? 'Não salvo' : 'Falta definir'}
                </span>
              </div>

              <p className="text-xs text-[#A8A29A] leading-relaxed">
                {menuLinkUnconfirmed
                  ? 'Não sabemos ainda qual link está valendo. Toque em Salvar Alterações para conferir.'
                  : savedSlug
                  ? 'O seu cardápio está online e pode ser acessado de qualquer lugar. Altere a parte final abaixo para personalizar o seu link exclusivo.'
                  : 'Seu cardápio ainda não tem link. Escreva abaixo como ele vai terminar e toque em Salvar Alterações.'}
              </p>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1 flex items-center bg-[#0C0A08] border border-[#2A211A] rounded-xl overflow-hidden shadow-xs">
                  <span className="bg-[#141210] px-3 py-2 text-xs text-[#A8A29A] font-mono select-none border-r border-[#2A211A] shrink-0 truncate max-w-[150px] sm:max-w-none">
                    ?menu=
                  </span>
                  <input
                    ref={linkInputRef}
                    type="text"
                    value={menuSlug}
                    onChange={(e) => { setMenuSlug(cleanMenuSlugInput(e.target.value)); setLinkError(''); }}
                    aria-label="Final do link do cardápio"
                    aria-invalid={linkError !== ''}
                    aria-describedby="menu-link-status"
                    placeholder="link-do-cardapio"
                    className="w-full px-3 py-2 text-xs font-mono font-bold text-white bg-transparent focus:outline-none"
                    title="Altere esta parte para mudar o link do seu cardápio"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    disabled={!isLinkSaved}
                    className={`disabled:opacity-40 disabled:cursor-not-allowed px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${
                      copied
                        ? 'bg-[#1F1209] text-[#FB923C] border-[#4A2A10]'
                        : 'bg-[#141210] text-slate-300 border-[#2A211A] hover:bg-[#181512]'
                    }`}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copied ? 'Copiado!' : 'Copiar'}</span>
                  </button>

                  <a
                    href={isLinkSaved ? menuUrl : undefined}
                    aria-disabled={!isLinkSaved}
                    target="_blank"
                    rel="noreferrer"
                    className="aria-disabled:opacity-40 aria-disabled:pointer-events-none px-3.5 py-2 btn-sushi-primary text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 shadow-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Testar</span>
                  </a>
                </div>
              </div>

              {!savedSlug && !menuSlug && suggestedSlug && (
                <button
                  type="button"
                  onClick={() => { setMenuSlug(suggestedSlug); setLinkError(''); }}
                  className="text-xs font-bold text-[#FB923C] hover:underline cursor-pointer text-left break-all"
                >
                  Usar "{suggestedSlug}"
                </button>
              )}
              <p id="menu-link-status" role="status" className={`text-xs leading-relaxed ${linkError ? 'text-red-400 font-semibold' : 'text-[#A8A29A]'}`}>
                {linkError || (!isLinkSaved && menuSlug ? 'Salve as alterações para ativar este link.' : '')}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Nome Fantasia do Restaurante</label>
              <input
                type="text"
                required
                value={establishmentName}
                onChange={(e) => setEstablishmentName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm input-sushi focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">WhatsApp de Atendimento</label>
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm input-sushi focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">Subtítulo do Cardápio</label>
            <textarea
              value={menuDescription}
              onChange={(e) => setMenuDescription(e.target.value)}
              placeholder="Ex: Especialistas em culinária japonesa, temakis crocantes e combinados artesanais."
              rows={2}
              className="w-full px-3.5 py-2.5 text-sm input-sushi focus:outline-none resize-none"
            />
            <p className="text-[11px] text-[#A8A29A] mt-1">Aparece abaixo do nome do restaurante, no topo do cardápio.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Endereço Físico</label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-[#A8A29A] absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 text-sm input-sushi focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Taxa de Entrega (R$)</label>
              <div className="relative">
                <Truck className="w-4 h-4 text-[#A8A29A] absolute left-3.5 top-3" />
                <input
                  type="number"
                  step="0.10"
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 text-sm input-sushi focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Tempo de Entrega Estimado</label>
              <div className="relative">
                <Clock className="w-4 h-4 text-[#A8A29A] absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={deliveryTime}
                  onChange={(e) => setDeliveryTime(e.target.value)}
                  placeholder="Ex: 30-45 min"
                  className="w-full pl-10 pr-4 py-2.5 text-sm input-sushi focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Chave Pix */}
          <div className="bg-[#181512] p-4.5 rounded-xl border border-[#2A211A] space-y-3 shadow-xs">
            <span className="text-xs font-bold text-[#F5F0EA] flex items-center gap-1.5 uppercase tracking-wider border-b border-[#2A211A] pb-3">
              <Tag className="w-4 h-4 text-[#FB923C]" /> Pix
            </span>
            <p className="text-[11px] text-[#A8A29A]">Preenchido, esses dados são enviados junto com o pedido no WhatsApp sempre que o cliente escolher pagar via Pix — assim ele já pode pagar na hora.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Tipo de Chave</label>
                <input
                  type="text"
                  value={pixKeyType}
                  onChange={(e) => setPixKeyType(e.target.value)}
                  placeholder="Ex: CNPJ, CPF, Telefone, E-mail"
                  className="w-full px-3.5 py-2.5 text-sm input-sushi focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Favorecido</label>
                <input
                  type="text"
                  value={pixPayeeName}
                  onChange={(e) => setPixPayeeName(e.target.value)}
                  placeholder="Nome de quem recebe"
                  className="w-full px-3.5 py-2.5 text-sm input-sushi focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Chave Pix</label>
                <input
                  type="text"
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                  placeholder="Número/e-mail/chave"
                  className="w-full px-3.5 py-2.5 text-sm input-sushi focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Horário de Atendimento e Status da Loja */}
          <div className="bg-[#181512] p-4.5 rounded-xl border border-[#2A211A] space-y-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#2A211A] pb-3">
              <span className="text-xs font-bold text-[#F5F0EA] flex items-center gap-1.5 uppercase tracking-wider">
                <Clock className="w-4 h-4 text-[#FB923C]" /> Horário de Atendimento e Status
              </span>

              {/* Live Status indicator */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#A8A29A]">Status no site:</span>
                <div className={`px-2.5 py-1 rounded-full text-xs font-extrabold flex items-center gap-1.5 border ${
                  isCurrentlyOpen 
                    ? 'bg-[#22C55E]/15 text-[#22C55E] border-[#22C55E]/40' 
                    : 'bg-[#EF4444]/20 text-[#EF4444] border-[#EF4444]/50'
                }`}>
                  <span className={`w-2 h-2 rounded-full ${isCurrentlyOpen ? 'bg-[#22C55E] animate-pulse' : 'bg-[#EF4444]'}`}></span>
                  <span>{isCurrentlyOpen ? 'ABERTO' : 'FECHADO'}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">Horário Abertura</label>
                <input
                  type="time"
                  value={openingTime}
                  onChange={(e) => setOpeningTime(e.target.value)}
                  style={{ colorScheme: 'dark' }}
                  className="w-full px-3 py-2 text-xs input-sushi focus:outline-none cursor-pointer"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">Horário Fechamento</label>
                <input
                  type="time"
                  value={closingTime}
                  onChange={(e) => setClosingTime(e.target.value)}
                  style={{ colorScheme: 'dark' }}
                  className="w-full px-3 py-2 text-xs input-sushi focus:outline-none cursor-pointer"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-2">
                Dias de Funcionamento (Marque os dias que irá atender)
              </label>
              <div className="flex flex-wrap gap-2 mb-2.5">
                {ALL_WEEK_DAYS.map((day) => {
                  const isSelected = operatingDaysList.includes(day.code);
                  return (
                    <button
                      key={day.code}
                      type="button"
                      onClick={() => toggleDay(day.code)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                        isSelected
                          ? 'bg-[#F97316] text-white border-[#F97316] shadow-sm'
                          : 'bg-[#141210] text-[#A8A29A] border-[#2A211A] hover:border-[#3A312A]'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-transparent border border-[#A8A29A]'}`}></span>
                      <span>{day.label}</span>
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={openingDays}
                onChange={(e) => setOpeningDays(e.target.value)}
                placeholder="Ex: Segunda a Domingo"
                className="w-full px-3 py-2 text-xs input-sushi focus:outline-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-1 border-t border-[#2A211A]/50">
              <button
                type="button"
                onClick={() => setIsStoreOpenManual(!isStoreOpenManual)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer flex items-center gap-2 ${
                  isStoreOpenManual
                    ? 'bg-[#EF4444]/20 text-[#EF4444] border-[#EF4444]/40 hover:bg-[#EF4444]/30'
                    : 'bg-[#22C55E]/20 text-[#22C55E] border-[#22C55E]/40 hover:bg-[#22C55E]/30'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>{isStoreOpenManual ? 'Forçar Fechamento do Cardápio' : 'Abrir Cardápio Agora'}</span>
              </button>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-2">Paleta de Cores do Cardápio</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {colors.map((c) => (
                <button
                  type="button"
                  key={c.value}
                  onClick={() => setPrimaryColor(c.value)}
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs font-bold text-slate-200 transition-all cursor-pointer ${
                    primaryColor === c.value 
                      ? 'border-[#F97316] bg-[#1F1209]' 
                      : 'border-[#2A211A] bg-[#181512] hover:border-slate-600'
                  }`}
                >
                  <div className="w-4 h-4 rounded-full shrink-0 shadow-xs" style={{ backgroundColor: c.value }}></div>
                  <span className="truncate">{c.name}</span>
                  {primaryColor === c.value && <Check className="w-3.5 h-3.5 ml-auto text-[#FB923C]" />}
                </button>
              ))}

              {/* Custom Color Picker Option */}
              <div
                className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs font-bold text-slate-200 transition-all ${
                  !colors.some(c => c.value === primaryColor)
                    ? 'border-[#F97316] bg-[#1F1209]' 
                    : 'border-[#2A211A] bg-[#181512] hover:border-slate-600'
                }`}
              >
                <div className="relative w-5 h-5 rounded-full shrink-0 overflow-hidden border border-[#2A211A]">
                  <input
                    id="custom-color-picker"
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="absolute inset-0 w-10 h-10 -translate-x-2 -translate-y-2 cursor-pointer p-0 border-0"
                  />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-[9px] text-[#A8A29A] font-normal leading-none mb-0.5">Personalizada</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-[10px] text-slate-200 uppercase truncate leading-none">{primaryColor}</span>
                    <label htmlFor="custom-color-picker" className="p-0.5 text-[#A8A29A] hover:text-slate-200 rounded cursor-pointer transition-all flex items-center justify-center" title="Editar cor">
                      <Edit2 className="w-2.5 h-2.5" />
                    </label>
                  </div>
                </div>
                {!colors.some(c => c.value === primaryColor) && <Check className="w-3.5 h-3.5 ml-auto text-[#FB923C] shrink-0" />}
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-2">Estilo das Categorias no Cardápio</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setCategoryStyle('default')}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-2.5 ${
                  categoryStyle === 'default'
                    ? 'border-[#F97316] bg-[#1F1209]'
                    : 'border-[#2A211A] bg-[#181512] hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200">Estilo Padrão</span>
                  {categoryStyle === 'default' && <Check className="w-3.5 h-3.5 text-[#FB923C]" />}
                </div>
                {/* mini preview */}
                <div className="flex gap-1.5 overflow-hidden">
                  <span className="px-2.5 py-1 rounded-full text-[9px] font-black bg-[#F97316] text-white shrink-0">⭐ Destaques</span>
                  <span className="px-2.5 py-1 rounded-full text-[9px] font-bold bg-black border border-[#262626] text-[#9CA3AF] shrink-0">🍣 Sushi</span>
                  <span className="px-2.5 py-1 rounded-full text-[9px] font-bold bg-black border border-[#262626] text-[#9CA3AF] shrink-0">🥤 Bebidas</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCategoryStyle('komy')}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-2.5 ${
                  categoryStyle === 'komy'
                    ? 'border-[#F97316] bg-[#1F1209]'
                    : 'border-[#2A211A] bg-[#181512] hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200">Estilo Cápsula</span>
                  {categoryStyle === 'komy' && <Check className="w-3.5 h-3.5 text-[#FB923C]" />}
                </div>
                {/* mini preview */}
                <div className="flex gap-1 bg-black rounded-full p-1 overflow-hidden w-fit max-w-full">
                  <span className="px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider bg-[#F97316] text-black shrink-0">⭐ Destaques</span>
                  <span className="px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider text-[#9CA3AF] shrink-0">🍣 Sushi</span>
                </div>
              </button>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">Tema Inicial do Cardápio</label>
            <select
              value={themeMode}
              onChange={(e: any) => setThemeMode(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm input-sushi focus:outline-none"
            >
              <option value="dark" className="bg-[#141210] text-white">Modo Escuro (Sushi Premium Dark)</option>
              <option value="light" className="bg-[#141210] text-white">Modo Claro</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Logomarca */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 block">Logomarca do Cardápio</label>
              <div className="flex items-center gap-3 bg-[#181512] p-2.5 rounded-xl border border-[#2A211A]">
                <img 
                  src={logoUrl || "https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=100"} 
                  alt="Logo preview" 
                  className="w-10 h-10 rounded-full object-cover border border-[#2A211A] shrink-0 bg-[#0C0A08]"
                />
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#141210] text-[11px] font-bold text-slate-200 hover:text-white border border-[#2A211A] rounded-lg hover:bg-[#2A211A] transition-colors shadow-xs shrink-0">
                      {isUploadingLogo ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 text-[#FB923C] animate-spin" />
                          <span>Otimizando...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-[#FB923C]" />
                          <span>Upload Logo</span>
                        </>
                      )}
                      <input 
                        type="file" 
                        accept="image/*" 
                        disabled={isUploadingLogo}
                        className="hidden" 
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            try {
                              setIsUploadingLogo(true);
                              const compressed = await compressImage(file, 400, 400, 0.85);
                              setLogoUrl(compressed);
                            } catch (err) {
                              console.error('Erro ao otimizar imagem da logo:', err);
                            } finally {
                              setIsUploadingLogo(false);
                            }
                          }
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="Ou cole a URL da logo (https://...)"
                    className="w-full px-2.5 py-1 text-[11px] font-mono input-sushi focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Banner */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 block">Banner de Cabeçalho</label>
              <div className="flex items-center gap-3 bg-[#181512] p-2.5 rounded-xl border border-[#2A211A]">
                <img 
                  src={bannerUrl || "https://images.unsplash.com/photo-1611143669185-af224c5e3252?w=500"} 
                  alt="Banner preview" 
                  className="w-12 h-10 rounded-lg object-cover border border-[#2A211A] shrink-0 bg-[#0C0A08]"
                />
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#141210] text-[11px] font-bold text-slate-200 hover:text-white border border-[#2A211A] rounded-lg hover:bg-[#2A211A] transition-colors shadow-xs shrink-0">
                      {isUploadingBanner ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 text-[#FB923C] animate-spin" />
                          <span>Otimizando...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-[#FB923C]" />
                          <span>Upload Banner</span>
                        </>
                      )}
                      <input 
                        type="file" 
                        accept="image/*" 
                        disabled={isUploadingBanner}
                        className="hidden" 
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            try {
                              setIsUploadingBanner(true);
                              const compressed = await compressImage(file, 1200, 600, 0.82);
                              setBannerUrl(compressed);
                            } catch (err) {
                              console.error('Erro ao otimizar banner:', err);
                            } finally {
                              setIsUploadingBanner(false);
                            }
                          }
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={bannerUrl}
                    onChange={(e) => setBannerUrl(e.target.value)}
                    placeholder="Ou cole a URL do banner (https://...)"
                    className="w-full px-2.5 py-1 text-[11px] font-mono input-sushi focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {!isDemoMode && (
            <div className="pt-4 border-t border-[#2A211A] flex flex-col sm:flex-row items-center justify-between gap-4">
              {saveSuccess ? (
                <div className="w-full sm:w-auto flex items-center gap-2 px-3.5 py-2 bg-[#22C55E]/15 border border-[#22C55E]/40 text-[#22C55E] rounded-xl text-xs font-bold animate-fadeIn">
                  <Check className="w-4 h-4" />
                  <span>Identidade Visual e Horário salvos com sucesso!</span>
                </div>
              ) : linkError ? (
                <p className="text-xs font-semibold text-red-400">Confira o link do cardápio: veja o aviso no campo do link.</p>
              ) : <div />}
              <button
                type="submit"
                disabled={isSavingLink}
                className="w-full sm:w-auto px-6 py-3 btn-sushi-primary text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>{isSavingLink ? 'Salvando...' : 'Salvar Alterações'}</span>
              </button>
            </div>
          )}
        </form>

        {/* Live Device Simulator Preview Panel */}
        <div className="lg:col-span-5 flex flex-col items-center">
          <div className="text-center mb-4">
            <span className="text-[10px] font-mono font-bold text-[#FB923C] uppercase tracking-widest">Simulação em Tempo Real</span>
            <p className="text-xs text-[#A8A29A]">Veja como fica no smartphone do cliente</p>
          </div>

          {/* Smartphone Frame — mirrors the real PublicMenuPage's markup/classes
              (not the primaryColor picker below, which the real cardápio
              never actually applies) so this is what a customer really sees,
              not an idealized mockup. themeMode IS applied here, same as on
              the real home screen — the hero banner stays untouched by it on
              purpose (dark scrim + white text always), matching PublicMenuPage. */}
          <div className="w-[320px] h-[580px] rounded-[36px] bg-[#0C0A08] p-3 shadow-2xl border-[6px] border-[#2A211A] relative overflow-hidden flex flex-col justify-between">
            {/* Topnotch camera slot */}
            <div className="absolute top-1 left-1/2 transform -translate-x-1/2 w-24 h-4 bg-[#141210] rounded-full z-10 flex items-center justify-center">
              <div className="w-2 h-2 rounded-full bg-[#0C0A08]"></div>
            </div>

            {/* Inner frame mock cardápio */}
            <div className={`flex-1 rounded-[28px] overflow-y-auto overflow-x-hidden flex flex-col relative ${tPrev('bg-[#0A0A0A] text-white', 'bg-white text-[#1A1A1A]')}`}>
              {/* sticky top navbar */}
              <div className={`py-2 px-2.5 flex items-center justify-between shrink-0 sticky top-0 z-10 ${tPrev('border-b border-[#22201D] bg-[#0F0D0B]/95', 'border-b border-[#E5E5E5] bg-white/95')}`}>
                <div className="flex items-center gap-1.5 min-w-0">
                  <img
                    src={logoUrl || "https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=100"}
                    alt="Logo"
                    className={`w-6 h-6 rounded-full object-cover border shrink-0 ${tPrev('border-[#262626]', 'border-[#E5E5E5]')}`}
                  />
                  <div className="min-w-0 leading-tight">
                    <p className={`font-display font-black text-[9px] tracking-tight uppercase truncate ${tPrev('text-white', 'text-[#1A1A1A]')}`}>
                      {establishmentName}
                    </p>
                    <p className={`text-[6px] font-mono font-semibold tracking-wide truncate ${tPrev('text-[#9CA3AF]', 'text-[#4B5563]')}`}>
                      DELIVERY • CARDÁPIO DIGITAL
                    </p>
                  </div>
                </div>
                <div className="px-2 py-1 rounded-full bg-[#FF5200] text-white font-extrabold text-[8px] flex items-center gap-1 shrink-0">
                  <ShoppingCart className="w-2.5 h-2.5 fill-white text-white" />
                  <span className="font-mono font-black">R$ 0,00</span>
                </div>
              </div>

              <div className="p-2.5 space-y-3">
                {/* hero banner */}
                <div className="relative rounded-2xl overflow-hidden border border-[#262626] bg-[#0A0A0A] min-h-[110px] flex flex-col justify-between p-2.5">
                  <div className="absolute inset-0 z-0">
                    <img
                      src={bannerUrl || "https://images.unsplash.com/photo-1611143669185-af224c5e3252?w=500"}
                      alt="Banner"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-[#0A0A0A]/85"></div>
                  </div>

                  <div className="relative z-10 flex items-start justify-between gap-2">
                    <div className={`text-[6px] font-bold px-1.5 py-0.5 rounded-full flex items-center shrink-0 ${
                      isCurrentlyOpen
                        ? 'bg-[#22C55E]/20 border border-[#22C55E]/40 text-[#22C55E]'
                        : 'bg-[#EF4444]/20 border border-[#EF4444]/60 text-[#EF4444]'
                    }`}>
                      <span className="font-bold tracking-tight uppercase">
                        {isCurrentlyOpen ? 'Aberto' : 'Fechado'}
                      </span>
                    </div>
                    <div className="bg-[#161616]/90 border border-[#262626] px-1.5 py-1 rounded-lg flex items-center gap-1 text-[6px] text-[#9CA3AF] shrink-0">
                      <Clock className="w-2 h-2 text-[#FF6A00]" />
                      <span className="font-bold text-white font-mono">{deliveryTime || '30-45 min'}</span>
                    </div>
                  </div>

                  <div className="relative z-10 mt-3">
                    <h2 className="text-[13px] font-display font-black tracking-tight text-white uppercase leading-tight">
                      {establishmentName}
                    </h2>
                    <p className="text-[7px] text-[#9CA3AF] font-medium mt-0.5 line-clamp-2">
                      {menuDescription || 'Especialistas em culinária japonesa, temakis crocantes e combinados artesanais.'}
                    </p>
                  </div>
                </div>

                {/* categories + search — reflects the real categories and the chosen style live */}
                <div className="space-y-2">
                  <div className={`flex gap-1.5 overflow-x-auto scrollbar-none ${
                    categoryStyle === 'komy' ? `rounded-full p-1 ${tPrev('bg-black', 'bg-[#F3F4F6]')}` : ''
                  }`}>
                    {categories.map(cat => {
                      const isActive = previewActiveCategoryId === cat.id;
                      return (
                        <button
                          type="button"
                          key={cat.id}
                          onClick={() => setPreviewActiveCategoryId(cat.id)}
                          className={
                            categoryStyle === 'komy'
                              ? `px-2.5 py-1 rounded-full text-[8px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer flex items-center gap-1 shrink-0 transition-all ${
                                  isActive ? 'bg-[#FF6A00] text-black shadow-sm' : tPrev('bg-transparent text-[#9CA3AF]', 'bg-transparent text-[#6B7280]')
                                }`
                              : `px-2.5 py-1 rounded-full text-[8px] font-bold whitespace-nowrap cursor-pointer flex items-center gap-1 shrink-0 transition-all ${
                                  isActive
                                    ? 'bg-[#FF6A00] text-white shadow-sm'
                                    : tPrev('bg-black border border-[#262626] text-[#9CA3AF]', 'bg-white border border-[#E5E5E5] text-[#6B7280]')
                                }`
                          }
                        >
                          {renderPreviewCatIcon(cat.icon)}
                          <span>{cat.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative">
                    <Search className="w-2.5 h-2.5 text-[#9CA3AF] absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      readOnly
                      placeholder="Pesquisar produtos..."
                      className={`w-full pl-6 pr-2.5 py-1.5 text-[8px] rounded-xl placeholder-[#9CA3AF] ${tPrev('bg-black text-white border border-[#262626]', 'bg-white text-[#1A1A1A] border border-[#E5E5E5]')}`}
                    />
                  </div>
                </div>

                {/* product cards — the real products, same card layout as the live cardápio */}
                <div className="space-y-2.5">
                  {(products.length > 0 ? products.slice(0, 2) : [null, null]).map((p, idx) => (
                    <div
                      key={p ? p.id : idx}
                      className={`rounded-xl overflow-hidden flex flex-col ${tPrev('bg-black border border-[#262626]', 'bg-white border border-[#E5E5E5]')}`}
                    >
                      <div className={`relative h-20 w-full overflow-hidden ${tPrev('bg-[#0A0A0A]', 'bg-[#F3F4F6]')}`}>
                        {p && (
                          <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="p-2 flex flex-col gap-1.5">
                        <div>
                          <h5 className={`font-bold text-[9px] truncate ${tPrev('text-white', 'text-[#1A1A1A]')}`}>{p ? p.name : 'Seu produto aparece aqui'}</h5>
                          <p className={`text-[7px] line-clamp-1 mt-0.5 ${tPrev('text-[#9CA3AF]', 'text-[#4B5563]')}`}>{p ? p.description : 'Cadastre produtos em Cardápio para vê-los aqui.'}</p>
                        </div>
                        <div className={`flex items-center justify-between gap-2 pt-1 border-t ${tPrev('border-[#262626]/60', 'border-[#E5E5E5]')}`}>
                          <span className="text-[10px] font-black font-mono text-[#FF6A00]">
                            {p ? `R$ ${formatCurrency(getUnitPrice(p))}` : '—'}
                          </span>
                          <span className="bg-[#FF6A00] text-white text-[7px] font-bold px-2 py-1 rounded-lg flex items-center gap-0.5 shrink-0">
                            <span>Adicionar</span>
                            <ChevronRight className="w-2 h-2 text-white" />
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
