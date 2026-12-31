// Conteúdo da área "Vídeos Tutoriais" (estilo área de membros).
// Para trocar um vídeo: `videoUrl` aceita link do YouTube
// (youtube.com/watch?v=..., youtu.be/...) ou um arquivo .mp4 direto.
// `thumbnail` é opcional — vídeos do YouTube usam a capa do próprio vídeo.
// Os vídeos prontos ficam em public/tutoriais (comprimidos, com capa .jpg).
// As aulas que ainda usam SAMPLE são apenas EXEMPLOS até o vídeo ser gravado:
// ficam guardadas aqui, mas não aparecem na tela (ver TUTORIAL_MODULES no fim).

export interface TutorialLesson {
  id: string;
  title: string;
  description: string;
  duration: string; // ex: "4:32"
  videoUrl: string;
  thumbnail?: string;
}

export interface TutorialModule {
  id: string;
  title: string;
  subtitle: string;
  // Cores do degradê da capa do módulo
  coverFrom: string;
  coverTo: string;
  emoji: string;
  lessons: TutorialLesson[];
}

const VIDEOS = '/tutoriais';
const SAMPLE = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample';

export const ALL_TUTORIAL_MODULES: TutorialModule[] = [
  {
    id: 'primeiros-passos',
    title: 'Primeiros Passos',
    subtitle: 'Deixe o cardápio com a cara do seu restaurante',
    coverFrom: '#C2410C',
    coverTo: '#F97316',
    emoji: '🚀',
    lessons: [
      { id: 'pp-1', title: 'Boas-vindas ao Zushy — O que você vai aprender', description: 'Conheça o Zushy e o que você vai aprender na série.', duration: '0:50', videoUrl: `${VIDEOS}/1-1-boas-vindas.mp4`, thumbnail: `${VIDEOS}/1-1-boas-vindas.jpg` },
      { id: 'pp-2', title: 'Sua marca no cardápio — Visual + funcionamento', description: 'Logo, banner, cores, horário de atendimento, taxa de entrega, WhatsApp e Pix.', duration: '1:37', videoUrl: `${VIDEOS}/1-2-sua-marca-no-cardapio.mp4`, thumbnail: `${VIDEOS}/1-2-sua-marca-no-cardapio.jpg` },
      { id: 'pp-3', title: 'Como o cliente faz o pedido — Do cardápio ao WhatsApp', description: 'Veja o pedido pelo lado do cliente: produto, carrinho, checkout e a mensagem no WhatsApp.', duration: '0:58', videoUrl: `${VIDEOS}/1-3-como-o-cliente-faz-o-pedido.mp4`, thumbnail: `${VIDEOS}/1-3-como-o-cliente-faz-o-pedido.jpg` }
    ]
  },
  {
    id: 'cardapio',
    title: 'Cardápio que Vende',
    subtitle: 'Monte um cardápio pensado para vender mais',
    coverFrom: '#9A3412',
    coverTo: '#EA580C',
    emoji: '🍣',
    lessons: [
      { id: 'ca-1', title: 'Categorias e produtos', description: 'Organize as categorias e cadastre produtos com descrição, preço e foto.', duration: '1:19', videoUrl: `${VIDEOS}/2-1-categorias-e-produtos.mp4`, thumbnail: `${VIDEOS}/2-1-categorias-e-produtos.jpg` },
      { id: 'ca-2', title: 'Promoções e adicionais', description: 'Use preço promocional e produtos adicionais para aumentar o valor de cada pedido.', duration: '0:15', videoUrl: `${SAMPLE}/ForBiggerFun.mp4`, thumbnail: `${SAMPLE}/images/ForBiggerFun.jpg` },
      { id: 'ca-3', title: 'Combos e oferta no carrinho', description: 'Monte combos promocionais e sugira produtos no carrinho para aumentar o ticket médio.', duration: '0:15', videoUrl: `${SAMPLE}/ForBiggerJoyrides.mp4`, thumbnail: `${SAMPLE}/images/ForBiggerJoyrides.jpg` }
    ]
  },
  {
    id: 'pedidos',
    title: 'Operação',
    subtitle: 'Cuide dos pedidos no dia a dia',
    coverFrom: '#7C2D12',
    coverTo: '#DC2626',
    emoji: '🛵',
    lessons: [
      { id: 'pe-1', title: 'Pedidos ao vivo', description: 'Receba, aceite e despache os pedidos em tempo real e avise o cliente pelo WhatsApp.', duration: '14:48', videoUrl: `${SAMPLE}/Sintel.mp4`, thumbnail: `${SAMPLE}/images/Sintel.jpg` },
      { id: 'pe-2', title: 'Editar pedidos e mensagens', description: 'Corrija itens, aplique descontos e personalize as mensagens enviadas ao cliente.', duration: '0:15', videoUrl: `${SAMPLE}/ForBiggerBlazes.mp4`, thumbnail: `${SAMPLE}/images/ForBiggerBlazes.jpg` },
      { id: 'pe-3', title: 'Impressora Bluetooth', description: 'Conecte a impressora Bluetooth e configure a impressão automática dos pedidos.', duration: '12:14', videoUrl: `${SAMPLE}/TearsOfSteel.mp4`, thumbnail: `${SAMPLE}/images/TearsOfSteel.jpg` }
    ]
  },
  {
    id: 'vendas',
    title: 'Gestão e Crescimento',
    subtitle: 'Faça o cliente voltar e acompanhe seus resultados',
    coverFrom: '#B45309',
    coverTo: '#F59E0B',
    emoji: '📈',
    lessons: [
      { id: 've-1', title: 'Fidelidade e cupons', description: 'Configure pontos, prêmios e cupons de desconto para fazer o cliente voltar.', duration: '0:15', videoUrl: `${SAMPLE}/ForBiggerEscapes.mp4`, thumbnail: `${SAMPLE}/images/ForBiggerEscapes.jpg` },
      { id: 've-2', title: 'Seus números', description: 'Entenda o Dashboard, o Analytics Avançado e o Financeiro para saber se está lucrando.', duration: '0:15', videoUrl: `${SAMPLE}/ForBiggerFun.mp4`, thumbnail: `${SAMPLE}/images/ForBiggerFun.jpg` },
      { id: 've-3', title: 'Mercados', description: 'Venda no atacado para mercados.', duration: '9:56', videoUrl: `${SAMPLE}/BigBuckBunny.mp4`, thumbnail: `${SAMPLE}/images/BigBuckBunny.jpg` }
    ]
  }
];

// Só as aulas com vídeo de verdade; módulo sem nenhuma some. Trocar o SAMPLE
// pelo vídeo gravado basta para a aula aparecer, já contada no progresso.
export const withRealVideos = (modules: TutorialModule[]): TutorialModule[] =>
  modules
    .map(m => ({ ...m, lessons: m.lessons.filter(l => !l.videoUrl.startsWith(SAMPLE)) }))
    .filter(m => m.lessons.length > 0);

export const TUTORIAL_MODULES = withRealVideos(ALL_TUTORIAL_MODULES);
