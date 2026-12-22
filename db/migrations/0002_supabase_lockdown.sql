-- Supabase publishes the public schema through its REST API to the anon/authenticated roles.
-- drip never uses that API, so lock every table down. Skipped on plain Postgres.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table users enable row level security;
    alter table wallets enable row level security;
    alter table ledger enable row level security;
    alter table packets enable row level security;
    alter table shares enable row level security;
    revoke all on users, wallets, ledger, packets, shares from anon, authenticated;
  end if;
end $$;

-- The Worker connects as drip_app (created by hand with a generated password, BYPASSRLS),
-- which only gets what it needs:
--   grant usage on schema public to drip_app;
--   grant select, insert, update on users, wallets, ledger, packets, shares to drip_app;
--   grant usage, select on sequence ledger_id_seq to drip_app;
