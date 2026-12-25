-- 随机立减: on some weekdays the 站长 pays a little of what people buy at the shops he picked.
create table promo (
  id         boolean primary key default true check (id),
  payer_id   bigint references users(id),                 -- whose 💧 it is: the 站长 who turned it on. null = off
  days       int[]  not null default '{5}' check (days <@ array[1, 2, 3, 4, 5, 6, 7]), -- Monday = 1, Beijing time
  min_off    bigint not null default 1    check (min_off >= 1),
  max_off    bigint not null default 200  check (max_off >= min_off and max_off <= 10000),
  min_order  bigint not null default 100  check (min_order >= 1),
  day_total  bigint not null default 2000 check (day_total >= 0),  -- all of it, in a day
  shop_total bigint not null default 500  check (shop_total >= 0), -- at one owner's shops, in a day
  updated_at timestamptz not null default now()
);
insert into promo default values;

-- Only at shops he picked: one by one, or all that somebody has.
alter table pay_apps add column promo boolean not null default false;
alter table users add column promo boolean not null default false;
alter table pay_orders
  add column off bigint not null default 0 check (off >= 0 and off < amount),
  add column off_transfer_id text references transfers(id),
  add column off_why text; -- why not, where it looked like cheating
create index pay_orders_off on pay_orders (paid_at desc) where off > 0 or off_why is not null;

alter table transfers drop constraint transfers_via_check;
alter table transfers add constraint transfers_via_check check (via in ('points', 'pay', 'refund', 'promo'));

-- What tells that two accounts are used by one person. Taken on the pay page and by shop owners, nowhere else.
alter table devices
  add column browser_id text, -- a random number the browser keeps through logins
  add column fp text,         -- hash of how this browser draws and sounds: the same in another profile or a private window
  add column hw text,         -- hash of the screen, cores and time zone: the same in another browser of that computer
  add column net text;        -- keyed hash of the network, never the address
create index devices_browser on devices (browser_id) where browser_id is not null;
create index devices_fp on devices (fp) where fp is not null;
create index devices_net on devices (net, hw) where net is not null;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter table promo enable row level security;
    revoke all on promo from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'drip_app') then
    grant select, update on promo to drip_app;
  end if;
end $$;
