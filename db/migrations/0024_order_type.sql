-- What the shop called this way of paying when it sent the order. It gets it back, as epay does: a shop that takes
-- Credit too can then tell them apart.
alter table pay_orders add column type text not null default 'epay';
