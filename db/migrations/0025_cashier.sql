-- 收银台: an order may also be paid in LDC, straight to the seller's own Credit app, or by a 转入 that pays it on arrival.
alter table pay_apps add column ldc boolean not null default false;
alter table pay_orders add column via text not null default 'drip' check (via in ('drip', 'ldc'));
-- Whoever pays at Credit need not be logged in here.
alter table pay_orders drop constraint pay_orders_check;
alter table pay_orders add constraint pay_orders_payer check (case when status = 'unpaid' then payer_id is null else payer_id is not null or via = 'ldc' end);

-- One try to pay an order at Credit. Credit's own order runs out after a while, so there may be several.
-- extra: paid although the order was paid already; it goes back.
create table pay_legs (
  id         text primary key,
  order_id   text not null references pay_orders(id),
  user_id    bigint references users(id),
  pid        text not null,
  secret_enc text, -- only as long as we may have to ask or give back
  amount     bigint not null check (amount > 0),
  status     text not null default 'pending' check (status in ('pending', 'done', 'extra', 'refunded', 'dead')),
  trade_no   text,
  note       text,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  done_at    timestamptz
);
create index pay_legs_order on pay_legs (order_id, created_at desc);
create index pay_legs_open on pay_legs (checked_at nulls first) where status in ('pending', 'extra');

-- A 转入 made for an order. waiting: the order has not been tried yet.
alter table credit_orders add column pay_for text references pay_orders(id);
alter table credit_orders add column waiting boolean not null default false;
create index credit_orders_waiting on credit_orders (done_at) where waiting;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table pay_legs enable row level security;
    revoke all on pay_legs from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on pay_legs to drip_app;
  end if;
end $$;
