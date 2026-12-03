-- SPEC §12 success metrics: remember the score an issue had when the user saved it.
alter table saved_issues add column if not exists score integer;
