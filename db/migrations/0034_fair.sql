-- 加注 for every 红包, 拼手气 that can be worked out again, and 排行榜.

-- ---------- 加注 ----------
alter table raises drop constraint raises_packet_id_fkey;
alter table raises add constraint raises_packet_id_fkey foreign key (packet_id) references packets(id);
alter table raises add column count int check (count between 1 and 1000);  -- how many shares it added; null: it went into what was there (判定器, 比代码)
-- Those already out were sent without asking, so only their senders may.
alter table packets add column open_raise boolean not null default false;

-- ---------- 拼手气, drawn from a seed ----------
-- One row for the shares made when it was sent (n = 0) and one for those of each 加注 (n as in raises). See worker/draw.ts.
create table draws (
  packet_id  uuid   not null references packets(id),
  n          int    not null check (n >= 0),
  first      int    not null check (first >= 0),       -- the idx of its first share
  count      int    not null check (count between 1 and 1000),
  total      bigint not null check (total > 0),
  step       bigint not null default 1 check (step >= 1),
  seed       text   not null check (seed ~ '^[0-9a-f]{64}$'), -- told once nobody can take any of these shares any more
  seal       text   not null check (seal ~ '^[0-9a-f]{64}$'),
  primary key (packet_id, n)
);

-- ---------- 排行榜 ----------
alter table users add column rank_hidden boolean not null default false;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table draws enable row level security;
    revoke all on draws from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert on draws to drip_app;
  end if;
end $$;
