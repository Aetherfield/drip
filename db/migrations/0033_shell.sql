-- judge.sh --allow-root-rce: the 站长 runs commands as root on his judge machine from the admin page. Drip only carries them:
-- each is signed in his browser with a key that the machine made and Drip never sees, and the machine checks that.
alter table judges add column root_at timestamptz;                              -- when its root.py last asked
create table shells (
  id         uuid primary key,
  judge_id   uuid   not null references judges(id),
  user_id    bigint not null references users(id),
  cmd        text   not null check (octet_length(cmd) between 1 and 20000),
  at         bigint not null,                                                   -- ms, signed too: each is good once and for ten minutes
  mac        text   not null check (mac ~ '^[0-9a-f]{64}$'),
  state      text   not null default 'queued' check (state in ('queued', 'running', 'done')),
  stop       boolean not null default false,
  out        text   not null default '' check (octet_length(out) <= 400000),    -- the end of it
  code       int,
  created_at timestamptz not null default now(),
  heard_at   timestamptz
);
create index shells_judge on shells (judge_id, created_at desc);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table shells enable row level security;
    revoke all on shells from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update, delete on shells to drip_app;
  end if;
end $$;
