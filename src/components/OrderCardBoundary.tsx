import React, { Component, ErrorInfo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Order } from '../types';
import { formatOrderCode } from '../utils/formatters';

const Card = ({ order, render }: Props) => <>{render(order)}</>;

interface Props {
  order: Order;
  render: (order: Order) => React.ReactNode;
}

// One card per boundary: an order that can't be drawn shows a small warning in
// its place instead of taking the whole Pedidos screen (and every other
// order) down with it. Tries again when that order changes.
export default class OrderCardBoundary extends Component<Props, { failedOrder: Order | null }> {
  public state: { failedOrder: Order | null } = { failedOrder: null };

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Pedido não pôde ser mostrado:', this.props.order?.id, error.message, info.componentStack);
  }

  public static getDerivedStateFromError() {
    return { failedOrder: FAILED };
  }

  public static getDerivedStateFromProps(props: Props, state: { failedOrder: Order | null }) {
    if (state.failedOrder === FAILED) return { failedOrder: props.order };
    if (state.failedOrder && state.failedOrder !== props.order) return { failedOrder: null };
    return null;
  }

  public render() {
    const { order, render } = this.props;
    if (!this.state.failedOrder) return <Card order={order} render={render} />;
    return (
      <div role="alert" className="bg-[#141210] rounded-2xl border border-red-500/30 p-5 text-xs text-[#A8A29A] space-y-2">
        <p className="flex items-center gap-2 font-bold text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {typeof order?.id === 'string' ? formatOrderCode(order) : 'Pedido'}
        </p>
        <p>Este pedido veio com dados inválidos e não pôde ser mostrado. Os outros pedidos não foram afetados. Se precisar, chame o suporte.</p>
      </div>
    );
  }
}

// Marks "just failed" until getDerivedStateFromProps knows which order it was.
const FAILED = {} as Order;
