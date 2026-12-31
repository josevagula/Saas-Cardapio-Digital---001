import { AlertTriangle, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

// After an internet drop (see orderCatchup.ts): orders that exist but couldn't
// be read, and orders that came all at once and so didn't print by themselves.
export default function OrdersCatchupNotice() {
  const { ordersCatchup: { unread, notPrinted }, dismissNotPrinted } = useApp();
  const box = 'm-4 mb-0 flex items-start gap-3 rounded-xl shrink-0 border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-left';

  return (
    <>
      {unread > 0 && (
        <div role="alert" className={box}>
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-sm font-bold text-[#F5F0EA]">
              {unread === 1 ? 'Falta 1 pedido na tela.' : `Faltam ${unread} pedidos na tela.`}
            </p>
            <p className="text-xs text-[#D6CFC6] leading-relaxed">Não foi possível carregar. Recarregue a página para ver todos os pedidos.</p>
          </div>
        </div>
      )}
      {notPrinted > 0 && (
        <div role="alert" className={box}>
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-sm font-bold text-[#F5F0EA]">
              {notPrinted === 1 ? '1 pedido chegou e não foi impresso.' : `${notPrinted} pedidos chegaram de uma vez e não foram impressos.`}
            </p>
            <p className="text-xs text-[#D6CFC6] leading-relaxed">Em Pedidos, use o botão da impressora em cada pedido que quiser imprimir.</p>
          </div>
          <button type="button" onClick={dismissNotPrinted} aria-label="Fechar aviso" className="p-2 -m-1 text-[#D6CFC6] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
