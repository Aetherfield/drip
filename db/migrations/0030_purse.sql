-- What the 站长's own Credit account holds, told by the browser at his home (tools/credit-box) every five minutes.
-- Its key can only tell: it reads nothing.
create table purses (
  user_id     bigint primary key references users(id),
  hash        text not null unique,
  created_at  timestamptz not null default now(),
  state       text check (state in ('ok', 'login', 'shield', 'other', 'down')), -- the last thing it said
  heard_at    timestamptz,                      -- when it last said anything
  read_at     timestamptz,                      -- when it last saw the balance; the four numbers are of that moment
  available   bigint,
  soon        bigint,
  keep        bigint,                           -- what had to stay, out of available and soon together
  free        bigint,                           -- what was his to spend; below 0: missing
  short_since timestamptz                       -- free has been below 0 since then
);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table purses enable row level security;
    revoke all on purses from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update, delete on purses to drip_app;
  end if;
end $$;
