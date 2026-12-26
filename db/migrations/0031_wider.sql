-- 判定器, the rest of it: 联网, 加注, 三方积分, link params, Python. And 随机立减 says why there was none.

-- ---------- 三方积分: another site's points, protocol 1 of lafish's ----------
create table points (
  id         uuid primary key default gen_random_uuid(),
  name       text   not null check (char_length(name) between 1 and 8),
  unit       text   not null check (char_length(unit) between 1 and 8),
  step       bigint not null check (step between 1 and 10000000000),           -- the smallest amount, in 0.01
  url        text   not null check (url ~ '^https://'),
  added_by   bigint not null references users(id),
  on_        boolean not null default false,
  tested     text,                                                             -- JSON: how each step of the last 接口测试 went
  tested_at  timestamptz,
  created_at timestamptz not null default now()
);
create unique index points_name on points (lower(name));
-- What a sender pays with: a key of their own at the other site.
create table points_keys (
  user_id    bigint not null references users(id),
  points_id  uuid   not null references points(id),
  key_enc    text   not null,                                                  -- AES-GCM, as merchant.secret_enc
  account    text   not null,                                                  -- whose it is there
  updated_at timestamptz not null default now(),
  primary key (user_id, points_id)
);
alter table packets add column points_id uuid references points(id);
alter table packets drop constraint packets_currency_check;
alter table packets add constraint packets_currency_check check (currency in ('drip', 'ldc', 'points') and (currency = 'points') = (points_id is not null));
alter table packets drop constraint packets_check1;
alter table packets add constraint packets_check1 check (currency <> 'drip' or (pid is null and secret_enc is null and paused is null));

-- ---------- 判定器 ----------
alter table referee_versions add column lang text not null default 'js' check (lang in ('js', 'py'));
-- Those that ask other sites wait for them, so machines take them apart from the rest.
alter table tries add column net boolean not null default false;
alter table tries add column asked int not null default 0;                      -- requests of this judgment
alter table tries add column param text check (param ~ '^[A-Za-z0-9_-]{1,64}$'); -- ?p= of the link they came by
alter table trials add column net boolean not null default false;
alter table trials add column asked int not null default 0;
alter table trials add column vault text;                                       -- 密钥, sealed
alter table players add column param text;                                      -- ?p= of the link they share
alter table riddles add column vault text;                                      -- 密钥 of the sender, sealed; gone when it is over
alter table riddles add column site text;                                       -- https page that comes with it
alter table riddles add column open_raise boolean not null default false;       -- 允许加注: anybody, not only the sender
-- 加注: a gift to the pool. What nobody wins goes to the sender, as the rest does.
create table raises (
  packet_id  uuid   not null references riddles(packet_id),
  n          int    not null,
  user_id    bigint not null references users(id),
  amount     bigint not null check (amount >= 100),
  request_id text   not null,
  at         timestamptz not null default now(),
  primary key (packet_id, n)
);
create unique index raises_request on raises (user_id, request_id);

-- ---------- 随机立减 ----------
alter table pay_orders add column off_say text;                                 -- why there was none, where the buyer may know

-- ---------- 签名 ----------
alter table cards add column sign text check (length(sign) <= 6000 and sign ~ '^[0-9,; ]+$'); -- lines, see web/src/lib/sign.ts

-- ---------- 取消付款 ----------
alter table pay_orders add column cancelled_at timestamptz;                     -- the buyer left it; counts as run out until undone or ordered again

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table points enable row level security;
    alter table points_keys enable row level security;
    alter table raises enable row level security;
    revoke all on points, points_keys, raises from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on points to drip_app;
    grant select, insert, update, delete on points_keys to drip_app;
    grant select, insert on raises to drip_app;
  end if;
end $$;
