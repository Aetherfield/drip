-- 附带网页 for every 红包: a page of the sender's beside it. Until now only a 判定器 could bring one (riddles.site, still written).
alter table packets add column page_url text check (length(page_url) <= 500 and page_url ~ '^https://');
alter table packets add column page_auto boolean;                -- open it with the 红包. null: as its 判定器 says
alter table packets add column page_stopped_at timestamptz;      -- by the 站长: shown to nobody any more
