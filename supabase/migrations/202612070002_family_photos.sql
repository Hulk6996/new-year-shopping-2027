-- Only a logged-in member can retrieve a private family photo. Only owners and editors can create one.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('ny27-family-photos','ny27-family-photos',false,524288,array['image/webp'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

create function public.ny27_photo_access(p_object text,p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare access text;
begin
  if p_object is null or p_object !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$' then
    return false;
  end if;
  access := public.ny27_role(split_part(p_object,'/',1)::uuid);
  return case when p_write then coalesce(access in ('owner','editor'),false) else access is not null end;
end;
$$;
revoke all on function public.ny27_photo_access(text,boolean) from public,anon;
grant execute on function public.ny27_photo_access(text,boolean) to authenticated;

create policy ny27_photo_read on storage.objects for select to authenticated
  using (bucket_id='ny27-family-photos' and public.ny27_photo_access(name,false));
create policy ny27_photo_create on storage.objects for insert to authenticated
  with check (bucket_id='ny27-family-photos' and public.ny27_photo_access(name,true));
-- Photos are immutable so stale editors cannot overwrite a file and discarded versions can be restored.
