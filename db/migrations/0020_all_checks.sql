-- Six more to pick from. ALTCHA and 拖水滴 (drip) are answered here and need no keys. Tencent's secret holds three values, separated by spaces.
alter table human
  add column friendly_key text, add column friendly_secret text,
  add column yandex_key text, add column yandex_secret text,
  add column mtcaptcha_key text, add column mtcaptcha_secret text,
  add column tencent_key text, add column tencent_secret text,
  drop constraint human_kinds_check,
  add constraint human_kinds_check check (kinds <@ array['cap', 'altcha', 'drip', 'turnstile', 'hcaptcha', 'recaptcha', 'geetest', 'prosopo', 'friendly', 'yandex', 'mtcaptcha', 'tencent']),
  add check (not 'friendly' = any(kinds) or (friendly_key is not null and friendly_secret is not null)),
  add check (not 'yandex' = any(kinds) or (yandex_key is not null and yandex_secret is not null)),
  add check (not 'mtcaptcha' = any(kinds) or (mtcaptcha_key is not null and mtcaptcha_secret is not null)),
  add check (not 'tencent' = any(kinds) or (tencent_key is not null and tencent_secret is not null));
alter table packets
  drop constraint packets_checks_check,
  add constraint packets_checks_check check (checks <@ array['cap', 'altcha', 'drip', 'turnstile', 'hcaptcha', 'recaptcha', 'geetest', 'prosopo', 'friendly', 'yandex', 'mtcaptcha', 'tencent']);
