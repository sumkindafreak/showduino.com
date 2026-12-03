-- Preserve owner-only access through the existing moderation RPC.
create or replace function public.admin_record_file_removal(p_bucket text, p_path text, p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  still_stored boolean;
begin
  perform public.require_owner();
  if p_bucket is null or p_bucket not in ('community-images', 'hauntsync-avatars') then
    raise exception 'Unknown storage bucket.' using errcode = '22023';
  end if;
  if p_path is null or p_path !~ '^[0-9a-f-]{36}/(post|avatar)-[0-9a-f-]+[.](jpg|png|webp)$' then
    raise exception 'That is not a Showduino community file path.' using errcode = '22023';
  end if;
  select exists (
    select 1 from storage.objects o where o.bucket_id = p_bucket and o.name = p_path
  ) into still_stored;
  -- Detach the deleted community image and record the removal in one transaction.
  if p_bucket = 'community-images' and not still_stored then
    update public.community_posts
      set image_path = null, updated_at = now()
      where image_path = p_path;
  end if;
  perform public.log_moderation('file_removed', 'file', p_bucket || '/' || p_path, p_reason,
    jsonb_build_object('still_stored', still_stored));
end;
$$;
