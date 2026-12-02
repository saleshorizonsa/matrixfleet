-- MatrixFleet — Matrix HQ: platform admins and a database-managed price list.
--
-- hl_platform_admins: Matrix Infotech staff who may open /hq. Not a customer role; no customer can
--   read or change it (no policies, service role only). Rows are added by hand in the database.
-- hl_plan_prices: one row per plan × currency *version*. Changing a price inserts a new active row
--   and deactivates the old one, so the table is also the price history. Old rows keep their Stripe
--   price ids: existing subscriptions stay on the price they signed up for (Stripe prices are immutable).
create schema if not exists matrixfleet;
set search_path = matrixfleet, public, extensions;

create table if not exists hl_platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);
alter table hl_platform_admins enable row level security;
revoke all on hl_platform_admins from anon, authenticated;

create table if not exists hl_plan_prices (
  id uuid primary key default gen_random_uuid(),
  plan text not null check (plan in ('starter', 'growth', 'pro')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  price numeric(12,3) not null check (price > 0),
  extra_vehicle_price numeric(12,3) check (extra_vehicle_price is null or extra_vehicle_price > 0),
  stripe_price_id text,
  stripe_extra_price_id text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  replaced_at timestamptz,
  replaced_by uuid references auth.users(id) on delete set null
);
create unique index if not exists hl_plan_prices_active_uq on hl_plan_prices(plan, currency) where active;
create index if not exists hl_plan_prices_stripe_idx on hl_plan_prices(stripe_price_id);
create index if not exists hl_plan_prices_stripe_extra_idx on hl_plan_prices(stripe_extra_price_id);
alter table hl_plan_prices enable row level security;
revoke all on hl_plan_prices from anon, authenticated;
-- the public price list is public anyway; the server reads it with the service role

-- owned by the matrixfleet login (0003 convention); server code reaches them with the service role only
alter table hl_platform_admins owner to matrixfleet;
alter table hl_plan_prices owner to matrixfleet;
grant select, insert, update, delete on hl_platform_admins, hl_plan_prices to service_role;
grant select, insert, update, delete on hl_platform_admins, hl_plan_prices to postgres;

-- starting price list (same as the prices in the code); Stripe ids are filled in by the app
insert into hl_plan_prices (plan, currency, price, extra_vehicle_price)
select v.plan, v.currency, v.price, v.extra
from (values
  ('starter','GBP',39,null),('starter','EUR',45,null),('starter','PLN',189,null),('starter','SEK',499,null),
  ('starter','DKK',339,null),('starter','CZK',1129,null),('starter','HUF',17900,null),('starter','RON',229,null),
  ('starter','NOK',529,null),('starter','CHF',42,null),('starter','SAR',189,null),('starter','AED',179,null),
  ('starter','BHD',19,null),('starter','OMR',19,null),('starter','QAR',179,null),('starter','KWD',15,null),
  ('growth','GBP',119,9),('growth','EUR',139,10),('growth','PLN',589,45),('growth','SEK',1549,109),
  ('growth','DKK',1039,75),('growth','CZK',3479,249),('growth','HUF',55900,3990),('growth','RON',699,49),
  ('growth','NOK',1619,119),('growth','CHF',129,9),('growth','SAR',569,39),('growth','AED',559,39),
  ('growth','BHD',57,4),('growth','OMR',59,4),('growth','QAR',549,39),('growth','KWD',47,3.5),
  ('pro','GBP',279,7),('pro','EUR',325,8),('pro','PLN',1379,35),('pro','SEK',3599,89),
  ('pro','DKK',2429,59),('pro','CZK',8129,199),('pro','HUF',129900,3190),('pro','RON',1629,39),
  ('pro','NOK',3779,95),('pro','CHF',305,7),('pro','SAR',1339,32),('pro','AED',1299,32),
  ('pro','BHD',135,3.5),('pro','OMR',137,3.5),('pro','QAR',1289,32),('pro','KWD',109,3)
) as v(plan, currency, price, extra)
where not exists (select 1 from hl_plan_prices p where p.plan = v.plan and p.currency = v.currency);

-- Replace the active price for one plan × currency in a single transaction (old row kept as history).
-- Called by Matrix HQ with the service role after it has checked the user is a platform admin.
create or replace function hl_hq_set_price(p_plan text, p_currency text, p_price numeric, p_extra numeric, p_user uuid)
returns uuid language plpgsql security definer set search_path = matrixfleet, public, extensions as $$
declare v_id uuid;
begin
  if not exists (select 1 from hl_platform_admins where user_id = p_user) then
    raise exception 'not a platform admin';
  end if;
  update hl_plan_prices set active = false, replaced_at = now(), replaced_by = p_user
   where plan = p_plan and currency = p_currency and active;
  insert into hl_plan_prices (plan, currency, price, extra_vehicle_price, created_by)
  values (p_plan, p_currency, p_price, case when p_plan = 'starter' then null else p_extra end, p_user)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function hl_hq_set_price(text, text, numeric, numeric, uuid) from public, anon, authenticated;
grant execute on function hl_hq_set_price(text, text, numeric, numeric, uuid) to service_role;
alter function hl_hq_set_price(text, text, numeric, numeric, uuid) owner to postgres;
