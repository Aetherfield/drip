-- A refund names the payment it undoes, so frozen 💧 can go back the way it came.
alter table transfers add column undoes text;
