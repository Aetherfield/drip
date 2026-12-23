-- LDC 红包: the sender's own Credit app pays each taker directly. No 💧, wallet or ledger row is involved.
create table user_merchants (
  user_id    bigint primary key references users(id),
  pid        text not null,
  secret_enc text not null,                      -- AES-GCM, as merchant.secret_enc
  updated_at timestamptz not null default now()
);

alter table packets add column currency text not null default 'drip' check (currency in ('drip', 'ldc'));
-- The app this 红包 pays from, copied at creation so a later change of app does not strand it.
-- The secret is erased once nothing is left to pay.
alter table packets add column pid text;
alter table packets add column secret_enc text;
-- Why Credit refused to pay (余额不足, 已超过每日限额…). While set, nobody can take another share.
alter table packets add column paused text;
alter table packets add check (currency = 'ldc' or (pid is null and secret_enc is null and paused is null));

create table payouts (
  id         text primary key,                   -- out_trade_no; Credit accepts each only once per app
  packet_id  uuid   not null references packets(id),
  idx        int    not null,
  user_id    bigint not null references users(id),
  amount     bigint not null check (amount > 0),
  -- pending: no clear answer yet.  failed: Credit refused, will be retried.  void: the share went back.
  status     text   not null default 'pending' check (status in ('pending', 'done', 'failed', 'void')),
  note       text,
  trade_no   text,
  created_at timestamptz not null default now(),
  tried_at   timestamptz not null default now(),
  done_at    timestamptz
);
create unique index payouts_share on payouts (packet_id, idx) where status <> 'void';
create index payouts_open on payouts (tried_at) where status in ('pending', 'failed');
create index payouts_user on payouts (user_id, created_at desc);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table user_merchants enable row level security;
    alter table payouts enable row level security;
    revoke all on user_merchants, payouts from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update, delete on user_merchants to drip_app;
    grant select, insert, update on payouts to drip_app;
  end if;
end $$;
