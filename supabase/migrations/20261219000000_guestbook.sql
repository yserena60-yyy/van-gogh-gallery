create table public.guestbook_reflections (
  id uuid primary key default gen_random_uuid(),
  nickname text not null default '' check (char_length(nickname) <= 32),
  body text not null check (char_length(btrim(body)) between 1 and 400),
  language text not null check (language in ('en', 'zh', 'und')),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create index guestbook_approved_recent
on public.guestbook_reflections (created_at desc)
where approved;

alter table public.guestbook_reflections enable row level security;
revoke all on public.guestbook_reflections from public, anon, authenticated;
grant select, insert on public.guestbook_reflections to service_role;
