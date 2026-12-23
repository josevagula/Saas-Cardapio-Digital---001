-- Optional paid plan for a billing_exempt (cortesia) account (owner's choice,
-- 2026-12-21: Komy Sushi pays R$ 80/mês). With a price set, the account stays
-- exempt (never locked by the paywall) but the dashboard offers "Pagar plano":
-- the card goes through asaas-subscribe-card at this value, charged on the day
-- and monthly after that. If the subscription ends (cancelled or deleted in
-- Asaas), the account simply shows "Plano cortesia" again.
-- Not writable by clients: authenticated only has UPDATE on nome/telefone.
alter table public.profiles
  add column if not exists billing_custom_price numeric(10,2);

update public.profiles
  set billing_custom_price = 80.00
  where id = '53f075c3-02e7-42de-9c82-0c14bc3d8b30'; -- Komy Sushi
