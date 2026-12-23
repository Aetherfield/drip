-- Credit answers about an order only to the app that made it. Each order remembers its app, and the keys of
-- earlier apps are kept, so changing the app does not hide disputes on what was paid through the old one.
create table credit_apps (
  pid        text primary key,
  secret_enc text not null,                 -- AES-GCM, as merchant.secret_enc
  updated_at timestamptz not null default now()
);
insert into credit_apps (pid, secret_enc) select pid, secret_enc from merchant where pid is not null and secret_enc is not null;

alter table credit_orders add column pid text;
update credit_orders set pid = (select pid from merchant);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table credit_apps enable row level security;
    revoke all on credit_apps from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on credit_apps to drip_app;
  end if;
end $$;
