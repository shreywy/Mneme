-- Link previews (Discord, iMessage…) for share links, made by the app when a share is created or updated:
-- `blurb` is the one-line description and `card` the picture as base64 PNG or JPEG. The Pages Functions only
-- read these small columns; drawing the picture or parsing a big payload there went past the free plan's
-- CPU limit. Both are readable like the share itself: by anyone with the id, through functions.
-- ponytail: card isn't counted toward the storage cap (≤ ~300 KB per share); add it to count_share_storage if that matters.
alter table public.shares add column if not exists blurb text check (blurb is null or char_length(blurb) <= 300);
alter table public.shares add column if not exists card text
  check (card is null or (char_length(card) < 400000 and card ~ '^[A-Za-z0-9+/]+=*$'));

create or replace function public.get_share_preview(share_id text)
returns table (kind text, title text, blurb text, has_card boolean, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.kind, s.title, s.blurb, s.card is not null, s.updated_at from public.shares s where s.id = share_id
$$;
revoke all on function public.get_share_preview(text) from public;
grant execute on function public.get_share_preview(text) to anon, authenticated;

create or replace function public.get_share_card(share_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.card from public.shares s where s.id = share_id
$$;
revoke all on function public.get_share_card(text) from public;
grant execute on function public.get_share_card(text) to anon, authenticated;
