create table public.ny27_space_revisions (
  space_id uuid primary key references public.ny27_spaces(id) on delete cascade,
  revision bigint not null default 0 check (revision >= 0),
  changed_at timestamptz not null default now(),
  write_xid text
);
alter table public.ny27_space_revisions enable row level security;
revoke all on public.ny27_space_revisions from public, anon, authenticated;
grant select on public.ny27_space_revisions to authenticated;

-- Only membership-gated revision notices are replicated. The record and audit tables stay private.
grant execute on function public.ny27_role(uuid) to authenticated;
create policy ny27_member_revisions on public.ny27_space_revisions for select to authenticated
  using (public.ny27_role(space_id) is not null);

insert into public.ny27_space_revisions(space_id)
select id from public.ny27_spaces on conflict do nothing;

create function public.ny27_initialize_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ny27_space_revisions(space_id) values (new.id);
  return null;
end;
$$;
create trigger ny27_space_initial_revision after insert on public.ny27_spaces
  for each row execute function public.ny27_initialize_revision();

create function public.ny27_raise_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target uuid;
declare transaction_id text := pg_current_xact_id()::text;
begin
  target := case when tg_op = 'DELETE' then old.space_id else new.space_id end;
  update public.ny27_space_revisions
    set revision = revision + 1, changed_at = now(), write_xid = transaction_id
    where space_id = target and write_xid is distinct from transaction_id;
  return null;
end;
$$;
create trigger ny27_changes_revision after insert or update on public.ny27_records
  for each row execute function public.ny27_raise_revision();
create trigger ny27_access_revision after insert or update or delete on public.ny27_members
  for each row execute function public.ny27_raise_revision();
create trigger ny27_invites_revision after insert or update on public.ny27_invites
  for each row execute function public.ny27_raise_revision();

create function public.ny27_revision(p_space uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare access text := public.ny27_role(p_space);
begin
  if access is null then raise insufficient_privilege using message = 'access'; end if;
  return (select jsonb_build_object('role',access,'revision',revision)
    from public.ny27_space_revisions where space_id=p_space);
end;
$$;
revoke all on function public.ny27_initialize_revision(),public.ny27_raise_revision(),public.ny27_revision(uuid)
  from public,anon,authenticated;
grant execute on function public.ny27_revision(uuid) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication where pubname='supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (select 1 from pg_publication_tables
      where pubname='supabase_realtime' and schemaname='public' and tablename='ny27_space_revisions') then
    alter publication supabase_realtime add table public.ny27_space_revisions;
  end if;
end;
$$;
