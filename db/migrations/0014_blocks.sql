-- 黑名单: people one sender does not want in their own 红包.
create table blocks (
  owner_id   bigint not null references users(id),
  user_id    bigint not null references users(id),
  created_at timestamptz not null default now(),
  primary key (owner_id, user_id),
  check (owner_id <> user_id)
);
create index blocks_user on blocks (user_id);

-- 封禁, by the 站长: may not grab or send. What they have stays theirs.
alter table users add column banned_at timestamptz, add column ban_reason text;
create index users_banned on users (banned_at desc) where banned_at is not null;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table blocks enable row level security;
    revoke all on blocks from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, delete on blocks to drip_app;
  end if;
end $$;
