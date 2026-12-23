-- How a 拼手气 红包 was cut: double (二倍均值), band (均值 ± spread %), cut (随机切). Null: 均分, or sent before this existed.
alter table packets add column rule text check (rule in ('double', 'band', 'cut'));
alter table packets add column spread int check (spread between 1 and 100);
alter table packets add check ((rule = 'band') is not distinct from (spread is not null) or rule is null and spread is null);
