-- Several 口令 can open the same 红包 (sha-256 hex each). null = no 口令 needed.
-- packets.password is no longer read; it stays until no old Worker version needs it.
alter table packets add column passwords text[] check (cardinality(passwords) between 1 and 32);
alter table packets add column hint text check (char_length(hint) <= 100);
update packets set passwords = array[password] where password is not null;
create index packets_passwords on packets using gin (passwords) where refunded_at is null;

-- The one Credit app the site takes 转入 with and pays 转出 from. One row.
create table merchant (
  one          boolean primary key default true check (one),
  pid          text,
  secret_enc   text,                                   -- AES-GCM, key derived from SESSION_SECRET
  fee_in       int     not null default 12 check (fee_in between 0 and 50),   -- percent, 流转费率
  fee_out      int     not null default 12 check (fee_out between 0 and 50),  -- percent, 分发费率
  daily_out    bigint  not null default 120000 check (daily_out >= 0),        -- 分 per day
  min_amount   bigint  not null default 100 check (min_amount >= 1),
  deposit_on   boolean not null default false,
  withdraw_on  boolean not null default false,
  updated_at   timestamptz not null default now(),
  check (not (deposit_on or withdraw_on) or (pid is not null and secret_enc is not null))
);
insert into merchant default values;

create table credit_orders (
  id          text primary key,                        -- our out_trade_no, unique at Credit too
  user_id     bigint not null references users(id),
  dir         text   not null check (dir in ('in', 'out')),
  gross       bigint not null check (gross > 0),       -- in: LDC the user pays;  out: 💧 taken, also what Credit deducts
  net         bigint not null check (net > 0 and net <= gross), -- in: 💧 credited; out: LDC that arrives
  status      text   not null default 'pending' check (status in ('pending', 'done', 'failed', 'disputed')),
  note        text,
  trade_no    text,
  created_at  timestamptz not null default now(),
  checked_at  timestamptz,
  done_at     timestamptz,
  disputed_at timestamptz
);
create index credit_orders_user on credit_orders (user_id, created_at desc);
create index credit_orders_pending on credit_orders (created_at) where status = 'pending';
create index credit_orders_watch on credit_orders (checked_at nulls first) where dir = 'in' and status in ('done', 'disputed');
create index credit_orders_out on credit_orders (created_at) where dir = 'out' and status <> 'failed';

-- 争议: the 💧 is taken back at once. What the wallet could not cover is owed, and while anything
-- is owed the account cannot send or withdraw; later income pays it off.
alter table wallets add column owed bigint not null default 0 check (owed >= 0);
alter table ledger drop constraint ledger_kind_check;
alter table ledger add constraint ledger_kind_check
  check (kind in ('send','grab','refund','mint','adjust','transfer_in','transfer_out','deposit','withdraw','dispute'));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table merchant enable row level security;
    alter table credit_orders enable row level security;
    revoke all on merchant, credit_orders from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, update on merchant to drip_app;
    grant select, insert, update on credit_orders to drip_app;
  end if;
end $$;
