-- The sender picks which 人机验证 a 红包 asks for: none, one or several. The 站长 only says which there are to pick from.
alter table human add column kinds text[] not null default '{}' check (kinds <@ array['cap', 'turnstile', 'hcaptcha']);
update human set kinds = array[kind] where kind is not null;
alter table human add check (not 'turnstile' = any(kinds) or (turnstile_key is not null and turnstile_secret is not null));
alter table human add check (not 'hcaptcha' = any(kinds) or (hcaptcha_key is not null and hcaptcha_secret is not null));
-- human.kind is no longer read; it stays until no old Worker version needs it.
alter table packets add column checks text[] not null default '{}' check (checks <@ array['cap', 'turnstile', 'hcaptcha']);
-- Those still open keep the check they were under.
update packets set checks = (select kinds from human) where refunded_at is null and expires_at > now();
