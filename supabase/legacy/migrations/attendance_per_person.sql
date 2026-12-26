-- 📁 invoicenov2/supabase/migrations/attendance_per_person.sql
-- Attendance on/off for each person (run AFTER attendance_setting.sql). Safe to run more than once.
--
-- The owner, or anyone with the Admin role in the company, can turn attendance off for
-- themselves or for any team member. Someone who is "off" gets no punch-in pop-up, no
-- "you haven't punched in" banner and no phone reminder, and isn't counted as absent.
-- The company switch (Business settings → Take attendance) still turns it off for everyone.

create table if not exists public.attendance_exemptions (
  company_owner_id uuid not null,
  user_id          uuid not null,
  turned_off_by    uuid,
  created_at       timestamptz not null default now(),
  primary key (company_owner_id, user_id)
);

alter table public.attendance_exemptions enable row level security;
-- No direct table access: everything goes through the functions below.
revoke all on public.attendance_exemptions from anon, authenticated;

-- Owner, or Admin role in that company?
create or replace function public.can_manage_attendance(p_owner uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    auth.uid() = p_owner
    or exists (select 1 from public.user_roles r
               where r.user_id = auth.uid() and r.company_owner_id = p_owner and r.role = 'admin')
  );
$$;
revoke all on function public.can_manage_attendance(uuid) from public, anon;
grant execute on function public.can_manage_attendance(uuid) to authenticated;

-- Does attendance apply to the signed-in person? (enabled)  And is the company switch on? (company_enabled)
-- Return columns changed, so the old version is dropped first.
drop function if exists public.company_attendance_settings(uuid[]);
create function public.company_attendance_settings(p_owners uuid[])
returns table (owner_id uuid, enabled boolean, company_enabled boolean)
language sql stable security definer set search_path = public as $$
  select o.id,
         coalesce(bs.attendance_enabled, true)
           and not exists (select 1 from public.attendance_exemptions e
                           where e.company_owner_id = o.id and e.user_id = auth.uid()),
         coalesce(bs.attendance_enabled, true)
  from unnest(p_owners) as o(id)
  left join public.business_settings bs on bs.user_id = o.id
  where o.id = auth.uid()
     or exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.company_owner_id = o.id)
$$;
revoke all on function public.company_attendance_settings(uuid[]) from public, anon;
grant execute on function public.company_attendance_settings(uuid[]) to authenticated;

-- Who has attendance turned off in this company (owner / admin only)
create or replace function public.attendance_off_members(p_owner uuid)
returns table (user_id uuid, turned_off_by uuid, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_manage_attendance(p_owner) then
    raise exception 'Only the owner or an admin can see this.';
  end if;
  return query
    select e.user_id, e.turned_off_by, e.created_at
    from public.attendance_exemptions e
    where e.company_owner_id = p_owner;
end $$;
revoke all on function public.attendance_off_members(uuid) from public, anon;
grant execute on function public.attendance_off_members(uuid) to authenticated;

-- Turn attendance on or off for one person (yourself or a team member)
create or replace function public.set_member_attendance(p_owner uuid, p_user uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_attendance(p_owner) then
    raise exception 'Only the owner or an admin can change this.';
  end if;
  if p_user <> p_owner and not exists (
       select 1 from public.user_roles r where r.user_id = p_user and r.company_owner_id = p_owner) then
    raise exception 'That person is not in this company.';
  end if;

  if p_on then
    delete from public.attendance_exemptions where company_owner_id = p_owner and user_id = p_user;
  else
    insert into public.attendance_exemptions (company_owner_id, user_id, turned_off_by)
    values (p_owner, p_user, auth.uid())
    on conflict (company_owner_id, user_id) do update set turned_off_by = excluded.turned_off_by, created_at = now();
  end if;
end $$;
revoke all on function public.set_member_attendance(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_attendance(uuid, uuid, boolean) to authenticated;

-- When someone leaves the company, forget their setting
create or replace function public.attendance_exemption_cleanup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.attendance_exemptions where company_owner_id = old.company_owner_id and user_id = old.user_id;
  return old;
end $$;
drop trigger if exists trg_attendance_exemption_cleanup on public.user_roles;
create trigger trg_attendance_exemption_cleanup after delete on public.user_roles
  for each row execute function public.attendance_exemption_cleanup();

notify pgrst, 'reload schema';