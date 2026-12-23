-- The owner refused the dispute at Credit: the LDC stays, but Credit's query never says "paid" again.
alter table credit_orders add column rejected_at timestamptz;

-- 争议 on 💧 payments, between buyer and seller, as at Credit: 7 days to open, 7 days to answer, silence refunds.
-- Open = dispute_at set and dispute_end null; the amount is frozen in the seller's wallet meanwhile.
alter table pay_orders add column transfer_id text references transfers(id);
alter table pay_orders add column dispute_at timestamptz;
alter table pay_orders add column dispute_reason text;
alter table pay_orders add column dispute_end text check (dispute_end in ('withdrawn', 'refused', 'refunded'));
alter table pay_orders add column dispute_reply text;
alter table pay_orders add check (dispute_at is null or status <> 'unpaid');
create index pay_orders_disputed on pay_orders (dispute_at) where dispute_at is not null and dispute_end is null;
create index pay_orders_transfer on pay_orders (transfer_id) where transfer_id is not null;
