-- 个人令牌: a person's own programs (hb) look at and grab 红包 as that person, and send them if allowed to.
create table tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     bigint not null references users(id),
  hash        text   not null unique,            -- sha-256; the token itself is shown once and not kept
  tail        text   not null,
  name        text   not null check (char_length(name) between 1 and 30),
  daily_limit bigint check (daily_limit > 0),    -- 分 a day (Beijing time) it may send in 红包; null = may not send
  created_at  timestamptz not null default now(),
  used_at     timestamptz,
  revoked_at  timestamptz
);
create index tokens_user on tokens (user_id);

-- The same request_id from the same person is the same 红包, however often it arrives.
alter table packets add column request_id text, add column request_hash text, add column token_id uuid;
create unique index packets_request on packets (sender_id, request_id) where request_id is not null;
create index packets_token_day on packets (token_id, created_at) where token_id is not null;
alter table shares add column token_id uuid;     -- grabbed with this token, null = on the page

-- Who may grab: from this LINUX DO trust level up (as of their last login here), and whether programs may.
alter table packets add column min_level smallint not null default 0 check (min_level between 0 and 4);
alter table packets add column tokens_ok boolean not null default true;

-- 我抢的.
create index shares_taker_recent on shares (taker_id, taken_at desc) where taker_id is not null;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table tokens enable row level security;
    revoke all on tokens from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on tokens to drip_app;
  end if;
end $$;
