export const PLAN_PRICE = 127;
export const FIRST_CHARGE_NOTICE_DAYS = 3;

// Day in Brazil as YYYY-MM-DD, whatever the timezone of the device.
const dayInBrazil = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

export interface FirstChargeInfo {
  date: string; // dd/mm/aaaa
  price: string; // "R$ 127"
  daysLeft: number; // 0 = today
}

// First charge of an account in its free trial, from 3 days before until the
// day itself; null when there is nothing to warn about. While 'trialing',
// periodEnd is the end of the day of the first charge (asaas-subscribe-card and
// asaas-webhook). Cortesia accounts come as 'exempt', so they never match.
export function firstChargeInfo(status: string, periodEnd: string | null, customPrice: number | null, now = new Date()): FirstChargeInfo | null {
  if (status !== 'trialing' || !periodEnd) return null;
  const end = new Date(periodEnd);
  if (isNaN(end.getTime())) return null;
  const endDay = dayInBrazil(end);
  const daysLeft = Math.round((Date.parse(endDay) - Date.parse(dayInBrazil(now))) / 86400000);
  if (daysLeft < 0 || daysLeft > FIRST_CHARGE_NOTICE_DAYS) return null;
  const value = customPrice ?? PLAN_PRICE;
  return {
    date: endDay.split('-').reverse().join('/'),
    price: `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`,
    daysLeft
  };
}
