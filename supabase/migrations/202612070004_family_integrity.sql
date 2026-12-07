-- Keep the existing RPC contract and lock order for previously saved offline queues.
alter table public.ny27_events add column actor_user_id uuid default auth.uid();
create index ny27_events_version_order on public.ny27_events(space_id,created_at desc,id);

alter function public.ny27_write(uuid,jsonb) rename to ny27_write_v1;
revoke all on function public.ny27_write_v1(uuid,jsonb) from public,anon,authenticated;

create function public.ny27_write(p_space uuid,p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare edit jsonb; k text; field text; member_field text; p jsonb; photo jsonb; file_id text;
declare old_operation public.ny27_events%rowtype;
begin
  perform 1 from public.ny27_spaces where id=p_space for update;
  if coalesce(public.ny27_role(p_space),'') not in ('owner','editor') then
    raise insufficient_privilege using message='access';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>30
      or octet_length(p_changes::text)>131072 then raise check_violation using message='change_limit'; end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(p_changes)) <> jsonb_array_length(p_changes)
      then raise check_violation using message='change_invalid'; end if;

  for edit in select value from jsonb_array_elements(p_changes) loop
    k := edit->>'key';
    if k is null or char_length(k)>250 or k !~ '^[a-zA-Z0-9_.:%~-]+$'
        or k !~ '^(guests|budget|travel|waste|area|scenario|transport|routeOrder|compare|fish|(selected|tasks|cards|preferred|recipes|calendar|menuRecipes):[^:]+|(items|mealSettings|logistics|catalog|userOffers|stores|cartGroups|groupItems|custom|comments):[^:]+:[^:]+)$'
        or (edit->>'expected') is null or edit->>'expected' !~ '^[0-9]{1,9}$'
        or not (edit ? 'value') then raise check_violation using message='change_invalid'; end if;
    select * into old_operation from public.ny27_events where space_id=p_space and id=(edit->>'id')::uuid;
    if found then
      if (old_operation.actor_user_id is not null and old_operation.actor_user_id is distinct from auth.uid())
          or old_operation.key is distinct from k or old_operation.version <> (edit->>'expected')::int + 1
          or old_operation.value is distinct from (edit->'value') then
        raise check_violation using message='change_id_reused';
      end if;
      continue;
    end if;
    if edit->'value' = 'null'::jsonb then continue; end if;
    if jsonb_typeof(edit->'value') is distinct from 'object' or not ((edit->'value') ? 'data')
        then raise check_violation using message='change_invalid'; end if;
    p := edit #> '{value,data}';
    field := split_part(k,':',1);
    member_field := split_part(k,':',3);

    if member_field in ('price','actualPrice') or field in ('budget','travel','waste') then
      if p <> 'null'::jsonb and (jsonb_typeof(p) <> 'number' or (p #>> '{}')::numeric not between 0 and 10000000)
        then raise check_violation using message='invalid_money'; end if;
    end if;
    if field = 'guests' and (jsonb_typeof(p) <> 'number' or (p #>> '{}')::numeric not between 1 and 250
        or (p #>> '{}')::numeric <> trunc((p #>> '{}')::numeric))
      then raise check_violation using message='invalid_guests'; end if;
    if field = 'comments' and (member_field <> 'text' or jsonb_typeof(p) <> 'string'
        or char_length(btrim(p #>> '{}')) not between 1 and 400)
      then raise check_violation using message='invalid_comment'; end if;
    if member_field = 'url' and p <> 'null'::jsonb and p <> '""'::jsonb
        and (jsonb_typeof(p) <> 'string' or (p #>> '{}') !~ '^https://[^/@[:space:]]+([/?#]|$)'
          or char_length(p #>> '{}')>2000)
      then raise check_violation using message='invalid_link'; end if;

    photo := case when member_field='photo' then p when field='recipes' then p->'photo' end;
    if photo is not null and photo <> 'null'::jsonb then
      file_id := photo->>'id';
      if jsonb_typeof(photo) <> 'object' or photo->>'scope' is distinct from p_space::text
          or file_id is null or file_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          or not exists (select 1 from storage.objects where bucket_id='ny27-family-photos'
            and name=p_space::text || '/' || file_id || '.webp') then
        raise check_violation using message='invalid_photo';
      end if;
    end if;
  end loop;
  return public.ny27_write_v1(p_space,p_changes);
end;
$$;
revoke all on function public.ny27_write(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ny27_write(uuid,jsonb) to authenticated;

create function public.ny27_unreferenced_photo(p_space uuid,p_file text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.ny27_records where space_id=p_space and
    (value #>> '{data,id}'=p_file or value #>> '{data,photo,id}'=p_file))
  and not exists (
    select 1 from (select previous,value from public.ny27_events
      where space_id=p_space order by created_at desc,id desc limit 60) e
    where e.value #>> '{data,id}'=p_file or e.value #>> '{data,photo,id}'=p_file
      or e.previous #>> '{data,id}'=p_file or e.previous #>> '{data,photo,id}'=p_file
  );
$$;

create function public.ny27_delete_photo(p_name text,p_created timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if not public.ny27_photo_access(p_name,true) or p_created is null
      or p_created > now() - interval '30 days' then return false; end if;
  target := split_part(p_name,'/',1)::uuid;
  perform 1 from public.ny27_spaces where id=target for update;
  return public.ny27_role(target) is not distinct from 'owner'
    and public.ny27_unreferenced_photo(target,split_part(split_part(p_name,'/',2),'.',1));
end;
$$;

create function public.ny27_unused_photos(p_space uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.ny27_role(p_space) is distinct from 'owner' then
    raise insufficient_privilege using message='access';
  end if;
  return coalesce((select jsonb_agg(name) from (
    select name from storage.objects where bucket_id='ny27-family-photos'
      and name like p_space::text || '/%' and created_at<=now() - interval '30 days'
      and public.ny27_unreferenced_photo(p_space,split_part(split_part(name,'/',2),'.',1))
    order by created_at limit 50
  ) candidates),'[]'::jsonb);
end;
$$;
revoke all on function public.ny27_unreferenced_photo(uuid,text),public.ny27_delete_photo(text,timestamptz),
  public.ny27_unused_photos(uuid) from public,anon,authenticated;
grant execute on function public.ny27_delete_photo(text,timestamptz),public.ny27_unused_photos(uuid) to authenticated;
create policy ny27_photo_cleanup on storage.objects for delete to authenticated
  using (bucket_id='ny27-family-photos' and public.ny27_delete_photo(name,created_at));
