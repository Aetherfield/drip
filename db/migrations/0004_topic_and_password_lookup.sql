-- A 红包 can say which Linux.DO topic it belongs to, so a topic link lists its 红包.
alter table packets add column topic_id bigint check (topic_id > 0);
create index packets_topic on packets (topic_id, created_at desc) where topic_id is not null;
-- 口令红包 can be found by their 口令 alone (we only store its hash).
create index packets_password on packets (password) where password is not null and refunded_at is null;
