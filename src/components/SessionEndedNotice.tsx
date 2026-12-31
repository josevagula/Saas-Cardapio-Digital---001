import { AlertTriangle, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

// Shown when the session ended by itself (not by "Sair da Sessão") while the
// panel was open: on the login screen, and again inside the panel if
// something hadn't been saved, so the owner checks it after coming back.
export default function SessionEndedNotice({ inPanel = false }: { inPanel?: boolean }) {
  const { session, sessionEnded, dismissSessionEnded } = useAuth();
  if (!sessionEnded || (inPanel && !(session && sessionEnded.unsaved))) return null;

  const title = inPanel ? 'Sua sessão terminou antes de salvar tudo.' : 'Sua sessão terminou. Entre de novo para continuar.';
  const detail = inPanel
    ? 'Confira pedidos, cardápio, pontos e Financeiro. Se faltarem pontos ou a receita de um pedido, volte o pedido uma etapa e marque "Entregue" de novo.'
    : sessionEnded.unsaved
    ? 'Suas últimas alterações podem não ter sido salvas, inclusive pontos e Financeiro. Depois de entrar, confira o que você fez por último.'
    : 'Se você estava enviando algo nessa hora, como um lançamento do Financeiro ou um resgate de pontos, confira se entrou antes de refazer.';

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-left ${inPanel ? 'm-4 mb-0 rounded-xl shrink-0' : 'mb-6 rounded-xl'}`}
    >
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
      <div className="flex-1 min-w-0 space-y-1">
        <p className="text-sm font-bold text-[#F5F0EA]">{title}</p>
        <p className="text-xs text-[#D6CFC6] leading-relaxed">{detail}</p>
      </div>
      {inPanel && (
        <button type="button" onClick={dismissSessionEnded} aria-label="Fechar aviso" className="p-2 -m-1 text-[#D6CFC6] hover:text-white cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
