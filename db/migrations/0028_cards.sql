-- 卡: everybody has one. Its number is an address to send 💧 to; with the CVV on its back it pays without logging in.
-- 邀请: how somebody comes to Pro, to Max, or to be an admin.

create table cards (
  user_id      bigint primary key references users(id),
  number       text   not null unique check (number ~ '^0254[0-9]{8}$'),
  tier         text   not null default 'drip' check (tier in ('drip', 'pro', 'max')),
  given        text   not null default 'drip' check (given in ('drip', 'pro', 'max')), -- the most they were ever invited to: they may go down and come back
  inviter_id   bigint references users(id),
  cvv_enc      text,                             -- null: never looked at, so nobody can pay with this card
  tries        int    not null default 0,        -- wrong CVVs in a row
  locked_until timestamptz,
  greeted_at   timestamptz,                      -- the card was handed over on the page
  created_at   timestamptz not null default now()
);

create table invites (
  id         uuid primary key default gen_random_uuid(),
  code       text   not null unique,
  by_id      bigint not null references users(id),
  look       text   not null check (look in ('pro', 'max', 'staff')),
  who        text,                               -- a LINUX DO name; null: whoever has the link
  who_id     bigint references users(id),        -- the same person, if they have been here
  most       int    not null check (most between 1 and 100),
  taken      int    not null default 0 check (taken <= most),
  ends_at    timestamptz not null,
  ended_at   timestamptz,
  created_at timestamptz not null default now(),
  check (who is null or most = 1),
  check (look <> 'staff' or who_id is not null)  -- an admin is somebody, never "whoever has the link"
);
create index invites_by on invites (by_id, created_at desc);
create table invite_takes (
  invite_id uuid   not null references invites(id),
  user_id   bigint not null references users(id),
  at        timestamptz not null default now(),
  primary key (invite_id, user_id)
);

-- Besides the 站长 in ADMIN_IDS, who is not in here and cannot be removed.
create table admins (
  user_id  bigint primary key references users(id),
  by_id    bigint not null references users(id),
  since    timestamptz not null default now(),
  ended_at timestamptz
);
-- Written before the thing is done, so that nothing can be done unrecorded; the answer is added after.
create table admin_log (
  id      bigserial primary key,
  user_id bigint not null references users(id),
  what    text   not null,
  body    text,                                  -- secrets are blanked
  status  int,
  at      timestamptz not null default now()
);

-- What the 站长's userscript asks with. It can read one thing: how much LDC must stay.
create table spare_keys (
  user_id    bigint primary key references users(id),
  hash       text not null unique,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);

alter table pay_orders add column by_card boolean not null default false;
create index pay_orders_by_card on pay_orders (payer_id, paid_at) where by_card;
alter table transfers drop constraint transfers_via_check;
alter table transfers add constraint transfers_via_check check (via in ('points', 'pay', 'refund', 'promo', 'send'));
create unique index transfers_send_no on transfers (from_id, out_trade_no) where via = 'send';

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table cards enable row level security;
    alter table invites enable row level security;
    alter table invite_takes enable row level security;
    alter table admins enable row level security;
    alter table admin_log enable row level security;
    alter table spare_keys enable row level security;
    revoke all on cards, invites, invite_takes, admins, admin_log, spare_keys from anon, authenticated;
    revoke all on sequence admin_log_id_seq from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on cards, invites, admins, spare_keys to drip_app;
    grant select, insert on invite_takes to drip_app;
    grant select, insert, update on admin_log to drip_app;
    grant usage, select on sequence admin_log_id_seq to drip_app;
  end if;
end $$;
