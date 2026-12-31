import React from 'react';
import { CalendarClock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { firstChargeInfo } from '../utils/firstCharge';

// Shown on top of every panel screen in the last days of the free trial (the
// Termos promise a warning before the first charge). Never in the Demonstração.
export default function FirstChargeNotice() {
  const { isDemoMode, subscriptionStatusRaw, subscriptionPeriodEnd, customPlanPrice } = useApp();
  const info = isDemoMode ? null : firstChargeInfo(subscriptionStatusRaw, subscriptionPeriodEnd, customPlanPrice);
  if (!info) return null;
  return (
    <div role="status" className="shrink-0 flex items-start gap-2.5 px-4 sm:px-6 md:px-8 py-3 bg-[#1F1209] border-b border-[#4A2A10] text-xs leading-relaxed text-[#F5F0EA]">
      <CalendarClock className="w-4 h-4 text-[#FB923C] shrink-0 mt-0.5" />
      <p>
        <strong className="text-[#FB923C]">
          {info.daysLeft === 0 ? `Seu teste grátis termina hoje (${info.date}).` : `Seu teste grátis termina em ${info.date}.`}
        </strong>{' '}
        {info.daysLeft === 0 ? 'A primeira cobrança' : 'Nesse dia, a primeira cobrança'} de {info.price} será feita no seu cartão.
        {' '}Se não quiser continuar, use “Cancelar assinatura”, no fim do menu do painel{info.daysLeft === 0 ? '.' : ', antes dessa data.'}
      </p>
    </div>
  );
}
