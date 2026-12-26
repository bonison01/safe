-- 📁 invoicenov2/supabase/attendance_setting.sql
-- Company setting: "Take attendance". When it is off, the punch-in pop-up, the
-- "You haven't punched in" banner and the phone's daily reminder are not shown for that company.
-- Safe to run more than once. Existing companies keep attendance ON.

alter table public.business_settings add column if not exists attendance_enabled boolean not null default true;

-- Whether each company takes attendance, readable by its owner and its team members
-- (so the setting works even where team members can't read business_settings directly).
create or replace function public.company_attendance_settings(p_owners uuid[])
returns table (owner_id uuid, enabled boolean)
language sql stable security definer set search_path = public as $$
  select o.id, coalesce(bs.attendance_enabled, true)
  from unnest(p_owners) as o(id)
  left join public.business_settings bs on bs.user_id = o.id
  where o.id = auth.uid()
     or exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.company_owner_id = o.id)
$$;

grant execute on function public.company_attendance_settings(uuid[]) to authenticated;

-- Only the owner turns it on or off (their own business_settings row)
create or replace function public.set_attendance_enabled(p_enabled boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.business_settings set attendance_enabled = p_enabled, updated_at = now() where user_id = auth.uid();
  if not found then
    raise exception 'Save your business profile (Business settings) first, then try again.';
  end if;
end $$;

grant execute on function public.set_attendance_enabled(boolean) to authenticated;

notify pgrst, 'reload schema';