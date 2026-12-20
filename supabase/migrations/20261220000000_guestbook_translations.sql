alter table public.guestbook_reflections
  add column translated_body text check (char_length(btrim(translated_body)) between 1 and 2400),
  add column translation_attempts smallint not null default 0 check (translation_attempts between 0 and 3),
  add column translation_attempted_at timestamptz;

grant update (translated_body, translation_attempts, translation_attempted_at)
on public.guestbook_reflections to service_role;

create function public.reset_guestbook_translation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.body is distinct from old.body or new.language is distinct from old.language then
    new.translated_body := null;
    new.translation_attempts := 0;
    new.translation_attempted_at := null;
  end if;
  return new;
end;
$$;

create trigger reset_guestbook_translation
before update of body, language on public.guestbook_reflections
for each row execute function public.reset_guestbook_translation();
