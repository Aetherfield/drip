-- 游戏: a 红包 whose sender's own program decides who gets what. The program runs on a judge machine (web/public/judge/games.py)
-- and keeps its state there. The money stays here: one untaken share (idx 0) is what is left of the pot, and everybody who
-- won has one of their own, which grows (idx = their seat).
alter table packets drop constraint packets_kind_check;
alter table packets add constraint packets_kind_check check (kind in ('lucky', 'equal', 'code', 'game'));

create table games (
  packet_id  uuid primary key references packets(id),
  about      text    not null check (char_length(about) <= 4000),
  source     text    not null check (octet_length(source) between 1 and 131072),
  page       text    not null check (octet_length(page) <= 524288),    -- '' = Drip's own plain one
  open       boolean not null,                                         -- the code can be read from the start, not only at the end
  hash       text    not null,                                         -- sha-256 of the source, shown from the start
  seed       text    not null,                                         -- of the dice; told at the end
  state      text    not null default 'waiting' check (state in ('waiting', 'running', 'over')),
  judge_id   uuid,
  seen_at    timestamptz,
  why        text,                                                     -- it ended because of this, null = as it should
  detail     text,                                                     -- for the sender
  wrong      text,                                                     -- the last thing that went wrong in the code, for the sender
  ended_at   timestamptz
);
create index games_live on games (state) where state <> 'over';

create table game_players (
  packet_id uuid   not null references games(packet_id),
  seat      int    not null check (seat >= 1),
  user_id   bigint not null references users(id),
  joined_at timestamptz not null default now(),
  primary key (packet_id, seat),
  unique (packet_id, user_id)
);

-- Every payment by its number, so that one told twice is paid once.
create table game_pays (
  packet_id uuid   not null references games(packet_id),
  n         int    not null check (n >= 1),
  seat      int    not null,
  amount    bigint not null check (amount > 0),
  at        timestamptz not null default now(),
  primary key (packet_id, n)
);

alter table judges add column games_at timestamptz; -- last asked for games: it can run them

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table games enable row level security;
    alter table game_players enable row level security;
    alter table game_pays enable row level security;
    revoke all on games, game_players, game_pays from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on games, game_players, game_pays to drip_app;
    grant delete on shares to drip_app;
  end if;
end $$;
