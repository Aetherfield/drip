-- 判定器: a 红包 without shares. A program looks at what people hand in and says who gets what of it.
alter table packets drop constraint packets_kind_check;
alter table packets add constraint packets_kind_check check (kind in ('lucky', 'equal', 'code', 'game', 'riddle'));
-- 封面.
alter table packets add column cover text not null default 'red' check (cover in ('red', 'wine', 'gold', 'night', 'steel', 'rain'));

-- A 判定器 is written once and used for many 红包. Its code follows the protocol of LeUKi/hb (kit, version 5): it says who gets
-- how much of the pool and when. It runs on a judge machine (web/public/judge/run.py); what it says is read and paid here.
create table referees (
  id         uuid primary key default gen_random_uuid(),
  author_id  bigint not null references users(id),
  name       text   not null check (char_length(name) between 1 and 20),
  about      text   not null default '' check (char_length(about) <= 60),
  based_on   uuid   references referees(id),
  open       boolean not null default false,                                  -- the code can be read by anybody, for good
  listed_at  timestamptz check (listed_at is null or open),                   -- in the 判定器广场
  picked_at  timestamptz,                                                     -- 站长精选
  down_at    timestamptz,                                                     -- taken down by the 站长
  down_why   text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index referees_author on referees (author_id, updated_at desc);
create index referees_listed on referees (listed_at desc) where listed_at is not null;
-- Only what passed its tests gets here, and it never changes: a 红包 keeps the one it was sent with.
create table referee_versions (
  referee_id uuid not null references referees(id),
  n          int  not null check (n >= 1),
  source     text not null check (octet_length(source) between 1 and 262144),
  tests      text not null check (octet_length(tests) <= 262144),
  page       text not null default '' check (octet_length(page) <= 262144),   -- its own page, in a frame
  decl       text not null,                                                   -- JSON: its params and rules, as read when it was tested
  created_at timestamptz not null default now(),
  primary key (referee_id, n)
);

create table riddles (
  packet_id  uuid primary key references packets(id),
  referee_id uuid not null,
  n          int  not null,
  note       text not null default '' check (char_length(note) <= 2000),
  params     text not null,                                                   -- JSON, all of them, as the code gets them
  seal       text,                                                            -- of those told only at the end
  salt       text not null,
  seed       text not null,                                                   -- told at the end
  seed_seal  text not null,
  state      text check (octet_length(state) <= 65536),                       -- JSON, for all
  view       text,                                                            -- JSON, what everybody sees
  view_at    timestamptz,
  judged     int  not null default 0,
  fails      int  not null default 0,                                         -- mistakes of the code in a row
  wrong      text,                                                            -- the last one, for the sender
  foreign key (referee_id, n) references referee_versions(referee_id, n)
);
create index riddles_referee on riddles (referee_id);
-- What each has got together and not been paid yet. Everybody is settled once.
create table players (
  packet_id  uuid   not null references riddles(packet_id),
  user_id    bigint not null references users(id),
  pending    bigint not null default 0 check (pending >= 0),
  settled_at timestamptz,
  state      text,                                                            -- JSON, only for the code
  view       text,                                                            -- JSON, only for this person
  input      text   not null default '',                                      -- the last one
  judged     int    not null default 0,
  primary key (packet_id, user_id)
);
-- 动态.
create table notes (
  packet_id  uuid   not null references riddles(packet_id),
  n          int    not null,
  user_id    bigint not null references users(id),
  text       text   not null,
  at         timestamptz not null default now(),
  primary key (packet_id, n)
);
create table tries (
  id         uuid primary key default gen_random_uuid(),
  packet_id  uuid   not null references riddles(packet_id),
  user_id    bigint not null references users(id),
  answer     text   not null check (octet_length(answer) between 1 and 65536),
  lang       text   check (lang in ('c', 'cpp', 'rust', 'js', 'py')),
  state      text   not null default 'queued' check (state in ('queued', 'running', 'done')),
  judge_id   uuid,
  leased_at  timestamptz,
  tries      int    not null default 0,
  why        text,                                                            -- null: the code looked at it
  say        text,
  added      bigint,
  pending    bigint,                                                          -- after it
  settled    boolean not null default false,
  amount     bigint,                                                          -- what was paid with it
  created_at timestamptz not null default now(),
  judged_at  timestamptz
);
create unique index tries_one_waiting on tries (packet_id, user_id) where state <> 'done';
-- One after the other: each sees what the one before left behind.
create unique index tries_one_running on tries (packet_id) where state = 'running';
create index tries_queue on tries (created_at) where state <> 'done';
create index tries_mine on tries (packet_id, user_id, created_at desc);

-- What somebody waits for before there is a 红包: tests of a 判定器, a form being filled in, one go without money, the opening.
create table trials (
  id         uuid primary key default gen_random_uuid(),
  user_id    bigint not null references users(id),
  kind       text   not null check (kind in ('deploy', 'fill', 'try', 'open')),
  job        text   not null check (octet_length(job) <= 1200000),
  about      text   not null check (octet_length(about) <= 900000),           -- ours, never told
  state      text   not null default 'queued' check (state in ('queued', 'running', 'done')),
  judge_id   uuid,
  result     text,
  created_at timestamptz not null default now()
);
create unique index trials_one on trials (user_id) where state <> 'done';
create index trials_queue on trials (created_at) where state <> 'done';

-- 比代码 again: programs run as they are, and whoever solves it first leads. The two from before are judged as they began.
alter table contests add column native boolean not null default false;
alter table contests add column limit_ms int not null default 2000 check (limit_ms between 200 and 5000);
alter table contests drop constraint contests_score_check;
alter table contests add constraint contests_score_check check (score in ('short', 'fuel', 'first') and (native or score <> 'first') and not (native and score = 'fuel'));
alter table entries drop constraint entries_lang_check;
alter table entries add constraint entries_lang_check check (lang in ('c', 'cpp', 'rust', 'js', 'py'));
alter table entries add column ms int;                                        -- of the slowest test
alter table judges add column speaks int not null default 2;                  -- 4: has the box for programs as they are, and for 判定器

-- Who a new function is for by now. None here: as the code says (worker/flags.ts).
create table flags (
  name       text primary key,
  level      text not null check (level in ('off', 'max', 'pro', 'all')),
  updated_at timestamptz not null default now()
);
-- 卡面: null = that of the tier.
alter table cards add column face text check (face in ('steel', 'wine', 'pine', 'rain'));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table referees enable row level security;
    alter table referee_versions enable row level security;
    alter table riddles enable row level security;
    alter table players enable row level security;
    alter table notes enable row level security;
    alter table tries enable row level security;
    alter table trials enable row level security;
    alter table flags enable row level security;
    revoke all on referees, referee_versions, riddles, players, notes, tries, trials, flags from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on referees, riddles, players, notes, tries, flags to drip_app;
    grant select, insert on referee_versions to drip_app;
    grant select, insert, update, delete on trials to drip_app;
  end if;
end $$;
