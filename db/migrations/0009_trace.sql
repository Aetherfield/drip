-- Following disputed 💧: from a 红包 to its takers, and the owner's "let it go".
create index ledger_ref on ledger (ref) where ref is not null;
alter table credit_orders add column released_at timestamptz;
