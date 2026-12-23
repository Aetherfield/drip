-- 私信: mail to the relay address LINUX DO Connect gives us for a person arrives as a private message.
alter table users add column mail_enc text;                          -- AES-GCM, as merchant.secret_enc
alter table users add column letters boolean not null default true;  -- they may switch it off

create table letters (
  id         bigserial primary key,
  user_id    bigint not null references users(id),
  key        text   not null unique,        -- one event, one letter
  title      text   not null,
  body       text   not null,
  status     text   not null default 'waiting' check (status in ('waiting', 'sent', 'failed')),
  tries      int    not null default 0,
  next_at    timestamptz not null default now(),
  note       text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index letters_waiting on letters (next_at) where status = 'waiting';
create index letters_sent on letters (sent_at) where status = 'sent';
create index letters_user on letters (user_id, created_at desc);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table letters enable row level security;
    revoke all on letters from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, insert, update on letters to drip_app;
    grant usage on sequence letters_id_seq to drip_app;
  end if;
end $$;
