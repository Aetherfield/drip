-- What a judge machine runs, and what the 站长 has asked it to change to.
alter table judges add column version text;
alter table judges add column counts text;   -- the part of it that decides how instructions are counted
alter table judges add column setup int;     -- of judge.sh, as it was run there; null = before there were versions
alter table judges add column want text;
alter table judges add column want_at timestamptz;
alter table judges add column note text;     -- why the last change did not work
alter table judges add column tried_at bigint; -- the last try we have heard of, by the machine's clock
