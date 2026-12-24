-- Three more 人机验证 to pick from: reCAPTCHA, GeeTest (极验) and Prosopo. Same shape as before: a public key, and a sealed secret.
alter table human
  add column recaptcha_key text, add column recaptcha_secret text,
  add column geetest_key text, add column geetest_secret text,
  add column prosopo_key text, add column prosopo_secret text,
  drop constraint human_kinds_check,
  add constraint human_kinds_check check (kinds <@ array['cap', 'turnstile', 'hcaptcha', 'recaptcha', 'geetest', 'prosopo']),
  add check (not 'recaptcha' = any(kinds) or (recaptcha_key is not null and recaptcha_secret is not null)),
  add check (not 'geetest' = any(kinds) or (geetest_key is not null and geetest_secret is not null)),
  add check (not 'prosopo' = any(kinds) or (prosopo_key is not null and prosopo_secret is not null));
alter table packets
  drop constraint packets_checks_check,
  add constraint packets_checks_check check (checks <@ array['cap', 'turnstile', 'hcaptcha', 'recaptcha', 'geetest', 'prosopo']);
