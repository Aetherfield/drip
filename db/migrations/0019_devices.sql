-- Every login is a device: it can be seen, and ended from any other one. A cookie counts only while its row does.
create table devices (
  id text primary key, -- in the signed cookie; worth nothing without the signature
  user_id bigint not null references users (id),
  browser text not null default '',
  system text not null default '',
  country text,
  city text,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz
);
create index devices_user on devices (user_id, seen_at desc);
-- Cookies from before this table get their row when they are first seen again, unless 退出所有设备 came in between.
alter table users add column out_at timestamptz;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table devices enable row level security;
    revoke all on devices from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update, delete on devices to drip_app;
  end if;
end $$;
