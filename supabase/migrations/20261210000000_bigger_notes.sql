-- A guide imported in parts merges into one notes page, which can pass the 256 KB a synced row was allowed
-- (a four-part exam guide did). Notes pages get 2 MB; the storage cap still limits the account's total.
alter table public.notes drop constraint if exists notes_doc_check;
alter table public.notes add constraint notes_doc_check check (pg_column_size(doc) < 2097152);
