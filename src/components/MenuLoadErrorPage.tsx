import React from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { SushiLogoEmblem } from './SushiIcons';

// The public menu couldn't be loaded (connection or server failure): the
// restaurant exists or not, we don't know — so never say "não encontrado".
export default function MenuLoadErrorPage({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="min-h-screen w-full bg-[#0C0A08] flex flex-col items-center justify-center gap-5 px-6 text-center">
      <SushiLogoEmblem size={48} />
      <div className="w-14 h-14 rounded-2xl bg-[#F97316]/10 border border-[#F97316]/30 flex items-center justify-center">
        <WifiOff className="w-7 h-7 text-[#FB923C]" />
      </div>
      <div className="space-y-2 max-w-md">
        <h1 className="text-xl font-display font-extrabold text-[#F5F0EA]">
          Não conseguimos carregar o cardápio
        </h1>
        <p className="text-sm text-[#B8AFA3] leading-relaxed">
          Pode ser a sua internet ou uma instabilidade nossa. Confira a conexão e tente de novo.
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 flex items-center justify-center gap-2 px-6 py-3 btn-sushi-primary text-white text-sm font-bold cursor-pointer"
      >
        <RefreshCw className="w-4 h-4" />
        Tentar de novo
      </button>
    </div>
  );
}
