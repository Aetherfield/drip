-- 签名 as a picture: written with pressure, or typed in a font that only that device has. cards.sign (lines) is what the first
-- ones were kept as; it is still shown until they sign anew.
create table signs (
  user_id bigint primary key references users(id),
  png     bytea not null check (octet_length(png) between 60 and 262144),
  at      timestamptz not null default now()
);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table signs enable row level security;
    revoke all on signs from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update, delete on signs to drip_app;
  end if;
end $$;
