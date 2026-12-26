-- 📁 invoicenov2/supabase/migrations/company_admin_settings.sql
-- Admins can open and save the company's Business settings (name, contact, invoice defaults,
-- bank, seal, signature) and turn "Take attendance" on or off — not just the owner.
-- Run AFTER attendance_setting.sql. Safe to run more than once.

-- Owner, or Admin role in that company?
create or replace function public.can_admin_company(p_owner uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    auth.uid() = p_owner
    or exists (select 1 from public.user_roles r
               where r.user_id = auth.uid() and r.company_owner_id = p_owner and r.role = 'admin')
  );
$$;
revoke all on function public.can_admin_company(uuid) from public, anon;
grant execute on function public.can_admin_company(uuid) to authenticated;

-- business_settings: admins read and save their company's row (the owner's own policies stay as they are)
drop policy if exists "Company admins can view business settings"   on public.business_settings;
drop policy if exists "Company admins can add business settings"    on public.business_settings;
drop policy if exists "Company admins can update business settings" on public.business_settings;

create policy "Company admins can view business settings" on public.business_settings
  for select to authenticated using (public.can_admin_company(user_id));
create policy "Company admins can add business settings" on public.business_settings
  for insert to authenticated with check (public.can_admin_company(user_id));
create policy "Company admins can update business settings" on public.business_settings
  for update to authenticated using (public.can_admin_company(user_id)) with check (public.can_admin_company(user_id));

-- Take attendance on/off for the whole company (owner or admin)
create or replace function public.set_company_attendance(p_owner uuid, p_enabled boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_admin_company(p_owner) then
    raise exception 'Only the owner or an admin can change this.';
  end if;
  update public.business_settings set attendance_enabled = p_enabled, updated_at = now() where user_id = p_owner;
  if not found then
    raise exception 'Save the business profile (Business settings) first, then try again.';
  end if;
end $$;
revoke all on function public.set_company_attendance(uuid, boolean) from public, anon;
grant execute on function public.set_company_attendance(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';