-- Run once in the Supabase SQL editor (already included in schema.sql for new projects).
-- Lets the super admin erase a closed account's personal data. History
-- (claims, points) stays, with the name and email removed.

create or replace function public.admin_erase_account(p_user uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role   text;
  v_status text;
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  if p_user = (select auth.uid()) then raise exception 'You cannot erase your own account'; end if;

  select role, status into v_role, v_status from public.profiles where id = p_user;
  if not found then raise exception 'Account not found'; end if;
  if v_role in ('super_admin','reviewer') then raise exception 'Staff accounts cannot be erased here'; end if;
  if v_status <> 'closed' then raise exception 'Close the account first, then erase it'; end if;

  update public.profiles
     set email = null, full_name = null, handle = null,
         stripe_customer_id = null, closed_reason = 'erased'
   where id = p_user;
  delete from public.venue_staff where user_id = p_user;

  perform public.log_event((select auth.uid()), 'account_erased', 'profile', p_user,
                           jsonb_build_object('reason', p_reason));
end;
$$;
