-- Admin balance adjustments (站长注资 / 扣回) get their own ledger kind; ref holds the reason.
alter table ledger drop constraint ledger_kind_check;
alter table ledger add constraint ledger_kind_check
  check (kind in ('send','grab','refund','mint','adjust','transfer_in','transfer_out','deposit','withdraw'));
