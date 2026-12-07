-- Family planner: membership and write checks are enforced at the database, including for anonymous Auth users.
create table public.ny27_spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create table public.ny27_members (
  space_id uuid not null references public.ny27_spaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 40),
  role text not null check (role in ('owner','editor','viewer')),
  joined_at timestamptz not null default now(),
  primary key (space_id,user_id)
);
create unique index ny27_one_owner on public.ny27_members(space_id) where role = 'owner';
create index ny27_members_by_user on public.ny27_members(user_id, space_id);
create table public.ny27_invites (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.ny27_spaces on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  role text not null check (role in ('editor','viewer')),
  expires_at timestamptz not null default (now() + interval '48 hours'),
  redeemed_at timestamptz,
  revoked_at timestamptz
);
create index ny27_invites_by_space on public.ny27_invites(space_id,expires_at);
create table public.ny27_records (
  space_id uuid not null references public.ny27_spaces on delete cascade,
  key text not null check (key ~ '^[a-zA-Z0-9_.:%~-]{1,250}$'),
  value jsonb,
  version int not null check (version > 0),
  changed_at timestamptz not null default now(),
  primary key (space_id,key)
);
create table public.ny27_events (
  space_id uuid not null references public.ny27_spaces on delete cascade,
  id uuid not null,
  actor text not null,
  key text not null,
  previous jsonb,
  value jsonb,
  version int not null,
  created_at timestamptz not null default now(),
  primary key (space_id,id)
);
create index ny27_events_recent on public.ny27_events(space_id,created_at desc);
alter table public.ny27_spaces enable row level security;
alter table public.ny27_members enable row level security;
alter table public.ny27_invites enable row level security;
alter table public.ny27_records enable row level security;
alter table public.ny27_events enable row level security;
revoke all on public.ny27_spaces, public.ny27_members, public.ny27_invites, public.ny27_records, public.ny27_events from public, anon, authenticated;

create function public.ny27_role(p_space uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.ny27_members where space_id = p_space and user_id = auth.uid();
$$;

create policy ny27_member_profile on public.ny27_members for select
  using (user_id = auth.uid() or public.ny27_role(space_id) = 'owner');
create policy ny27_member_spaces on public.ny27_spaces for select using (public.ny27_role(id) is not null);
create policy ny27_member_records on public.ny27_records for select using (public.ny27_role(space_id) is not null);
create policy ny27_member_events on public.ny27_events for select using (public.ny27_role(space_id) is not null);
create policy ny27_owner_invites on public.ny27_invites for select using (public.ny27_role(space_id) = 'owner');

create function public.ny27_create(p_name text, p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare space uuid;
begin
  if auth.uid() is null then raise insufficient_privilege using message = 'access'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from public.ny27_members where user_id=auth.uid() and role='owner') >= 12 then
    raise check_violation using message = 'space_limit';
  end if;
  insert into public.ny27_spaces(name) values (btrim(p_name)) returning id into space;
  insert into public.ny27_members(space_id,user_id,label,role) values (space,auth.uid(),btrim(p_label),'owner');
  return space;
end;
$$;

create function public.ny27_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'role',m.role)
    order by s.created_at desc), '[]'::jsonb)
  from public.ny27_members m join public.ny27_spaces s on s.id=m.space_id
  where m.user_id=auth.uid();
$$;

create function public.ny27_read(p_space uuid, p_history boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare access text := public.ny27_role(p_space);
begin
  if access is null then raise insufficient_privilege using message = 'access'; end if;
  return jsonb_build_object('role',access,'user',auth.uid(),
    'records',coalesce((select jsonb_agg(jsonb_build_object('key',key,'value',value,'version',version))
      from public.ny27_records where space_id=p_space),'[]'::jsonb),
    'members',case when p_history then coalesce((select jsonb_agg(jsonb_build_object('user',user_id,'label',label,'role',role)
      order by joined_at) from public.ny27_members where space_id=p_space),'[]'::jsonb) else '[]'::jsonb end,
    'invites',case when p_history and access='owner' then coalesce((select jsonb_agg(jsonb_build_object('id',id,'role',role,'expiresAt',expires_at))
      from public.ny27_invites where space_id=p_space and expires_at>now() and revoked_at is null and redeemed_at is null),'[]'::jsonb) else '[]'::jsonb end,
    'history',case when p_history then coalesce((select jsonb_agg(to_jsonb(e) order by created_at desc) from
      (select actor,key,previous,value,version,created_at from public.ny27_events where space_id=p_space order by created_at desc limit 60) e),'[]'::jsonb)
      else '[]'::jsonb end
  );
end;
$$;

create function public.ny27_invite(p_space uuid,p_token text,p_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invite uuid;
begin
  perform 1 from public.ny27_spaces where id=p_space for update;
  if public.ny27_role(p_space) is distinct from 'owner' then raise insufficient_privilege using message = 'access'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise check_violation using message = 'invalid_token'; end if;
  if (select count(*) from public.ny27_invites where space_id=p_space
    and expires_at>now() and revoked_at is null and redeemed_at is null) >= 20 then
    raise check_violation using message = 'invite_limit';
  end if;
  insert into public.ny27_invites(space_id,token_hash,role)
    values (p_space,encode(sha256(convert_to(p_token,'UTF8')),'hex'),p_role) returning id into invite;
  return invite;
end;
$$;

create function public.ny27_join(p_token text,p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invitation public.ny27_invites%rowtype;
begin
  if auth.uid() is null then raise insufficient_privilege using message = 'access'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise check_violation using message = 'invalid_token'; end if;
  select * into invitation from public.ny27_invites
    where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') for update;
  if not found or invitation.redeemed_at is not null or invitation.revoked_at is not null or invitation.expires_at <= now() then
    raise no_data_found using message = 'invite_invalid';
  end if;
  perform 1 from public.ny27_spaces where id=invitation.space_id for update;
  if (select count(*) from public.ny27_members where space_id=invitation.space_id) >= 30 then
    raise check_violation using message = 'member_limit';
  end if;
  insert into public.ny27_members(space_id,user_id,label,role) values (invitation.space_id,auth.uid(),btrim(p_label),invitation.role)
    on conflict (space_id,user_id) do nothing;
  update public.ny27_invites set redeemed_at=now() where id=invitation.id;
  return invitation.space_id;
end;
$$;

create function public.ny27_revoke(p_space uuid,p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.ny27_role(p_space) is distinct from 'owner' then raise insufficient_privilege using message = 'access'; end if;
  update public.ny27_invites set revoked_at=now() where id=p_invite and space_id=p_space and redeemed_at is null;
end;
$$;

create function public.ny27_member_access(p_space uuid,p_user uuid,p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.ny27_spaces where id=p_space for update;
  if public.ny27_role(p_space) is distinct from 'owner' then raise insufficient_privilege using message = 'access'; end if;
  if p_role='remove' then
    delete from public.ny27_members where space_id=p_space and user_id=p_user and role<>'owner';
  elsif p_role in ('editor','viewer') then
    update public.ny27_members set role=p_role where space_id=p_space and user_id=p_user and role<>'owner';
  else raise check_violation using message = 'role_invalid';
  end if;
end;
$$;

create function public.ny27_write(p_space uuid,p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare edit jsonb; k text; v jsonb; prior jsonb; ver int; entry uuid; expected int; actor_label text;
declare result jsonb := '[]'::jsonb;
begin
  perform 1 from public.ny27_spaces where id=p_space for update;
  select label into actor_label from public.ny27_members where space_id=p_space and user_id=auth.uid()
    and role in ('owner','editor');
  if actor_label is null then raise insufficient_privilege using message = 'access'; end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>30
    or octet_length(p_changes::text)>131072 then raise check_violation using message = 'change_limit'; end if;
  for edit in select value from jsonb_array_elements(p_changes) loop
    k := edit->>'key'; v := edit->'value'; entry := (edit->>'id')::uuid; expected := (edit->>'expected')::int;
    if k is null or k !~ '^[a-zA-Z0-9_.:%~-]{1,250}$' or expected is null or expected<0
      or entry is null or octet_length(v::text)>16384 then raise check_violation using message = 'change_invalid'; end if;
    if exists (select 1 from public.ny27_events where space_id=p_space and id=entry) then
      result := result || jsonb_build_array(jsonb_build_object('id',entry,'saved',true));
      continue;
    end if;
    select value, version into prior,ver from public.ny27_records where space_id=p_space and key=k;
    ver := coalesce(ver,0);
    if expected<>ver then
      result := result || jsonb_build_array(jsonb_build_object('id',entry,'saved',false,'record',
        jsonb_build_object('key',k,'value',prior,'version',ver)));
      continue;
    end if;
    if ver=0 and (select count(*) from public.ny27_records where space_id=p_space)>=6000 then
      raise check_violation using message='space_data_limit';
    end if;
    insert into public.ny27_records(space_id,key,value,version) values (p_space,k,v,ver+1)
      on conflict (space_id,key) do update set value=excluded.value,version=excluded.version,changed_at=now();
    insert into public.ny27_events(space_id,id,actor,key,previous,value,version) values (p_space,entry,actor_label,k,prior,v,ver+1);
    result := result || jsonb_build_array(jsonb_build_object('id',entry,'saved',true));
  end loop;
  return result;
end;
$$;

revoke execute on function public.ny27_role(uuid),public.ny27_create(text,text),public.ny27_list(),
  public.ny27_read(uuid,boolean),public.ny27_invite(uuid,text,text),public.ny27_join(text,text),
  public.ny27_revoke(uuid,uuid),public.ny27_member_access(uuid,uuid,text),public.ny27_write(uuid,jsonb) from public, anon;
grant execute on function public.ny27_create(text,text),public.ny27_list(), public.ny27_read(uuid,boolean),
  public.ny27_invite(uuid,text,text),public.ny27_join(text,text),public.ny27_revoke(uuid,uuid),
  public.ny27_member_access(uuid,uuid,text),public.ny27_write(uuid,jsonb) to authenticated;
