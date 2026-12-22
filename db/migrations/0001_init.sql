-- drip: first schema.
-- Money is stored as integer cents (分): 1💧 = 100. Never floats.

create table users (
  id          bigint primary key,            -- LINUX DO user id
  username    text not null,
  name        text,
  avatar      text,
  trust_level int  not null default 0,
  created_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now()
);

create table wallets (
  user_id  bigint primary key references users(id),
  balance  bigint not null default 0 check (balance >= 0)
);

-- Every change to a balance writes one row here, with the balance after it.
-- A wallet's balance must always equal the sum of its ledger deltas.
create table ledger (
  id            bigserial primary key,
  user_id       bigint not null references users(id),
  delta         bigint not null check (delta <> 0),
  balance_after bigint not null check (balance_after >= 0),
  kind          text   not null check (kind in ('send','grab','refund','mint','transfer_in','transfer_out','deposit','withdraw')),
  ref           text,
  created_at    timestamptz not null default now()
);
create index ledger_user on ledger (user_id, id desc);

create table packets (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,          -- short code used in links
  sender_id   bigint not null references users(id),
  kind        text not null check (kind in ('lucky','equal')),
  title       text not null check (char_length(title) between 1 and 40),
  total       bigint not null check (total > 0),
  count       int    not null check (count between 1 and 1000),
  password    text,                          -- sha-256 hex of the normalized 口令, null if none
  public      boolean not null default false,-- listed on 广场
  open_at     timestamptz not null default now(),
  expires_at  timestamptz not null,
  refunded_at timestamptz,
  created_at  timestamptz not null default now(),
  check (total >= count)                     -- at least 1 分 per share
);
create index packets_public on packets (created_at desc) where public;
create index packets_sender on packets (sender_id, created_at desc);
create index packets_expiring on packets (expires_at) where refunded_at is null;

-- One row per share, amounts decided when the packet is made.
-- Grabbing = taking one free row with FOR UPDATE SKIP LOCKED.
create table shares (
  packet_id uuid   not null references packets(id),
  idx       int    not null,
  amount    bigint not null check (amount > 0),
  taker_id  bigint references users(id),
  taken_at  timestamptz,
  primary key (packet_id, idx)
);
-- One share per person per packet. Two concurrent grabs by the same person:
-- the second one fails here.
create unique index shares_one_each on shares (packet_id, taker_id) where taker_id is not null;
create index shares_free on shares (packet_id, idx) where taker_id is null;
