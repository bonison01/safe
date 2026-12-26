-- 📁 invoicenov2/supabase/company_logo.sql
-- Company logo from Team settings (web + mobile). The owner or an admin of the company can set or remove it;
-- it is shown on job pages, the careers page, the job board and documents that use the logo.
-- The image itself goes to storage at business-docs/{owner id}/logo-<time>.<ext> (the team's own folder,
-- see security_hardening.sql). Safe to run more than once.

alter table public.business_settings add column if not exists logo_url text;

create or replace function public.set_company_logo(p_owner uuid, p_url text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare v_url text := nullif(btrim(p_url), '');
begin
  -- Owner, or an admin of this company
  if not (auth.uid() = p_owner or exists (
      select 1 from public.user_roles r where r.user_id = auth.uid() and r.company_owner_id = p_owner and r.role = 'admin')) then
    raise exception 'Only the owner or an admin can change the company logo.';
  end if;
  -- Only images from this company's own storage folder
  if v_url is not null and position('/business-docs/' || p_owner::text || '/' in v_url) = 0 then
    raise exception 'Upload the logo from Team settings.';
  end if;
  update public.business_settings set logo_url = v_url where user_id = p_owner;
  if not found then
    begin
      insert into public.business_settings (user_id, logo_url) values (p_owner, v_url);
    exception when others then
      raise exception 'Save your business details in Business settings first, then add the logo.';
    end;
  end if;
  return v_url;
end $$;
revoke all on function public.set_company_logo(uuid, text) from public, anon;
grant execute on function public.set_company_logo(uuid, text) to authenticated;