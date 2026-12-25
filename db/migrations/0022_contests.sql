-- 比代码: a 红包 that goes to the best programs when it ends. Its shares are the prizes, idx 0 for the first place.
alter table packets drop constraint packets_kind_check;
alter table packets add constraint packets_kind_check check (kind in ('lucky', 'equal', 'code'));

create table contests (
  packet_id  uuid primary key references packets(id),
  statement  text   not null check (char_length(statement) between 1 and 8000),
  tests      jsonb  not null,                                   -- [{in, out, show}]; those without show are nobody's business
  score      text   not null check (score in ('short', 'fuel')), -- fewest bytes of source, or fewest instructions
  settled_at timestamptz
);

create table entries (
  id         uuid primary key default gen_random_uuid(),
  packet_id  uuid   not null references contests(packet_id),
  user_id    bigint not null references users(id),
  lang       text   not null check (lang in ('c', 'cpp', 'rust', 'js')),
  source     text   not null,                                   -- emptied after the end, except each person's best
  bytes      int    not null,
  state      text   not null default 'queued' check (state in ('queued', 'running', 'done')),
  judge_id   uuid,
  leased_at  timestamptz,
  tries      int    not null default 0,
  passed     int    not null default 0,
  total      int    not null,
  fuel       bigint,                                            -- of all tests together; only when all passed
  why        text,                                              -- null once done: it passed everything
  detail     text,                                              -- for its author only
  created_at timestamptz not null default now(),
  judged_at  timestamptz
);
create unique index entries_one_waiting on entries (packet_id, user_id) where state <> 'done';
create index entries_queue on entries (created_at) where state <> 'done';
create index entries_board on entries (packet_id, user_id) where state = 'done' and why is null;
create index entries_mine on entries (packet_id, user_id, created_at desc);

-- The machines that run them. Each made its own key and is let in by the 站长, who compares the four digits.
create table judges (
  id         uuid primary key default gen_random_uuid(),
  hash       text not null unique,
  name       text not null,
  pair       text not null,
  ok_at      timestamptz,
  gone_at    timestamptz,
  seen_at    timestamptz,
  created_at timestamptz not null default now()
);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table contests enable row level security;
    alter table entries enable row level security;
    alter table judges enable row level security;
    revoke all on contests, entries, judges from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update, delete on contests, entries, judges to drip_app;
  end if;
end $$;
