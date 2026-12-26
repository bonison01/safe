<!-- 📁 safesight/supabase/schema/README.md -->
# Safesight database

The whole database belongs to **one company, Safesight**. Nobody gets their own company when
they sign up. Each login is a row in `app_users`. New accounts start as **pending** and see
nothing until the owner or an admin approves them in **Team access** and chooses what they can use.

## Install (new Supabase project)

1. Open `01_schema.sql`. Find **OWNER EMAIL** and replace `owner@safesight.in` with the email
   the owner will sign in with.
2. Supabase → SQL editor: run `01_schema.sql`, then `02_core_functions.sql`.
3. Sign up in the app with the owner email. That account becomes the active **owner**
   automatically. Everyone else waits for approval.
4. Deploy the edge functions: `send-otp`, `verify-otp`, `reset-password`, `delete-account`.
5. Regenerate the app's types if you change any SQL:
   `npx supabase gen types typescript --project-id <ref> > src/integrations/supabase/types.ts`

If the owner account already existed before you ran the SQL, run this once in the SQL editor:

```sql
insert into public.app_users (id, email, status, role, approved_at)
select id, lower(email), 'active', 'owner', now() from auth.users where lower(email) = 'owner@safesight.in'
on conflict (id) do update set status = 'active', role = 'owner';
```

## Roles & permissions

| Role | Can use |
|---|---|
| owner | Everything. One account only; can't be demoted, turned off or deleted |
| admin | Everything. Only the owner can make or change an admin |
| manager | invoices, customers, inventory (+ edit, history), cashbook, employees, HR, letters |
| custom | Exactly the boxes ticked in Team access |

One SQL function, `has_perm('invoices')`, decides access for every table. `src/lib/permissions.ts`
has the same rules for the screens. Change both together.

Per person you can also limit **locations** (`allowed_location_ids`), **invoice history**
(`history_access`) and whether they must **punch in** (`attendance_exempt`).

## Rewrite status

| Part | Status |
|---|---|
| SQL: all tables, permissions, row security, storage | ✅ done (`01_schema.sql`) |
| Core: login & approval, permissions, Team access, Company settings, My account, Home, Navbar | ✅ done |
| Inventory (products, variants, stock per location, defects, history) | ⏳ next: needs `10_inventory.sql` functions + pages |
| Invoices, drafts, saved invoices, bulk upload, customers | ⏳ |
| Purchases, cashbook, cashflow, loans | ⏳ |
| Employees, attendance, HR jobs & applicants, careers page, onboarding | ⏳ |
| Letters, invoice template, activity log, public store | ⏳ |

Pages marked ⏳ still use the old tables (`saved_invoices`, `inventory_products`, `user_roles`…).
They build, but they won't work against the new database until each is rewritten.

`supabase/legacy/migrations/` holds the old per-user SQL for reference only. **Don't run it.**
