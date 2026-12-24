-- 人机验证 before a 红包 is opened. One row; kind null = off.
create table human (
  one              boolean primary key default true check (one),
  kind             text check (kind in ('cap', 'turnstile', 'hcaptcha')),
  turnstile_key    text,
  turnstile_secret text,                               -- AES-GCM, as merchant.secret_enc
  hcaptcha_key     text,
  hcaptcha_secret  text,
  updated_at       timestamptz not null default now(),
  check (kind <> 'turnstile' or (turnstile_key is not null and turnstile_secret is not null)),
  check (kind <> 'hcaptcha' or (hcaptcha_key is not null and hcaptcha_secret is not null))
);
insert into human default values;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table human enable row level security;
    revoke all on human from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, update on human to drip_app;
  end if;
end $$;
