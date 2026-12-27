-- 有新红包私信我: one letter about the next 红包 for whoever asked, then it is off again. Null: did not ask.
alter table users add column tell_since timestamptz;
create index users_tell on users (tell_since) where tell_since is not null;
