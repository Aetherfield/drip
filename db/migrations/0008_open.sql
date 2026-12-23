-- 💧 for other sites: 密钥 (a site moves a user's own 💧, as in lafish 三方积分) and 收款应用 (a site is paid in 💧, epay style).

-- Every move of 💧 from one person to another. Both ledger rows carry this id as ref.
create table transfers (
  id           text primary key,
  from_id      bigint not null references users(id),
  to_id        bigint not null references users(id),
  amount       bigint not null check (amount > 0),
  via          text   not null check (via in ('points', 'pay', 'refund')),
  key_id       uuid,
  out_trade_no text,                             -- the calling site's own number (points only)
  remark       text,
  created_at   timestamptz not null default now()
);
-- The same number from the same account is the same transfer, whichever of the account's keys sent it.
create unique index transfers_out_no on transfers (from_id, out_trade_no) where via = 'points';
create index transfers_key_day on transfers (key_id, created_at) where key_id is not null;

create table api_keys (
  id          uuid primary key default gen_random_uuid(),
  user_id     bigint not null references users(id),
  hash        text   not null unique,            -- sha-256; the key itself is shown once and not kept
  tail        text   not null,
  name        text   not null check (char_length(name) between 1 and 30),
  daily_limit bigint check (daily_limit > 0),    -- 分 a day (Beijing time), null = whole balance
  created_at  timestamptz not null default now(),
  used_at     timestamptz,
  revoked_at  timestamptz
);
create index api_keys_user on api_keys (user_id);

create table pay_apps (
  pid        text primary key,
  owner_id   bigint not null references users(id),
  name       text not null check (char_length(name) between 1 and 30),
  home_url   text not null,
  notify_url text not null,
  return_url text not null,
  secret_enc text not null,                      -- readable by the Worker: MD5 signing needs the plain secret
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);
create index pay_apps_owner on pay_apps (owner_id);

create table pay_orders (
  id           text primary key,                 -- trade_no
  pid          text   not null references pay_apps(pid),
  out_trade_no text   not null,
  name         text   not null,
  amount       bigint not null check (amount > 0),
  notify_url   text   not null,
  return_url   text   not null,
  status       text   not null default 'unpaid' check (status in ('unpaid', 'paid', 'refunded')),
  payer_id     bigint references users(id),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  paid_at      timestamptz,
  refunded_at  timestamptz,
  notified_at  timestamptz,
  notify_tries int not null default 0,
  notify_next  timestamptz,                      -- null: nothing to send (unpaid, delivered, or given up)
  notify_note  text,
  unique (pid, out_trade_no),
  check ((status = 'unpaid') = (payer_id is null))
);
create index pay_orders_recent on pay_orders (pid, created_at desc);
create index pay_orders_notify on pay_orders (notify_next) where notify_next is not null;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table transfers enable row level security;
    alter table api_keys enable row level security;
    alter table pay_apps enable row level security;
    alter table pay_orders enable row level security;
    revoke all on transfers, api_keys, pay_apps, pay_orders from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on transfers, api_keys, pay_apps, pay_orders to drip_app;
  end if;
end $$;
