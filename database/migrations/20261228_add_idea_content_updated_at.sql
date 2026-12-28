-- "Newest" shows recently edited ideas first, not only recently added ones.
-- content_updated_at moves when an idea's content changes: title, description, game or type,
-- or when a clip or source link is added, changed or removed.
-- Organising (pin, collection, mission, Recording List, "downloaded") and the automatic
-- filling-in of YouTube titles and channels do not count.
-- Additive: one column, filled from created_at so today's order does not change.

alter table public.details add column if not exists content_updated_at timestamptz;
update public.details set content_updated_at = coalesce(created_at, now()) where content_updated_at is null;
alter table public.details alter column content_updated_at set default now();
alter table public.details alter column content_updated_at set not null;

create index if not exists details_content_updated_at_idx on public.details (content_updated_at desc, id desc);

create or replace function public.touch_idea_content()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.content_updated_at = now();
  return new;
end;
$$;

drop trigger if exists details_touch_content on public.details;
create trigger details_touch_content
before update of title, description, game_id, detail_type on public.details
for each row
when ((old.title, old.description, old.game_id, old.detail_type) is distinct from (new.title, new.description, new.game_id, new.detail_type))
execute function public.touch_idea_content();

create or replace function public.touch_idea_from_link()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    update public.details set content_updated_at = now() where id = old.detail_id;
  end if;
  if tg_op <> 'DELETE' then
    update public.details set content_updated_at = now() where id = new.detail_id;
  end if;
  return null;
end;
$$;

drop trigger if exists footage_touch_idea on public.footage;
create trigger footage_touch_idea after insert or delete on public.footage
for each row execute function public.touch_idea_from_link();

drop trigger if exists footage_touch_idea_on_update on public.footage;
create trigger footage_touch_idea_on_update after update of file_path, detail_id on public.footage
for each row when ((old.file_path, old.detail_id) is distinct from (new.file_path, new.detail_id))
execute function public.touch_idea_from_link();

drop trigger if exists sources_touch_idea on public.sources;
create trigger sources_touch_idea after insert or delete on public.sources
for each row execute function public.touch_idea_from_link();

drop trigger if exists sources_touch_idea_on_update on public.sources;
create trigger sources_touch_idea_on_update after update of url, note, detail_id on public.sources
for each row when ((old.url, old.note, old.detail_id) is distinct from (new.url, new.note, new.detail_id))
execute function public.touch_idea_from_link();

comment on column public.details.content_updated_at is 'Last change to the idea''s content or its clip/source links; the Newest sort uses it';
