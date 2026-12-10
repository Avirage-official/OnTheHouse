-- Run once in the Supabase SQL editor (already included in schema.sql for new projects).
-- Support tools for the super admin. Each needs 2FA and is written to the audit log.

create function public.admin_extend_deadline(p_claim uuid, p_days integer, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim public.claims;
  v_last  text;
  v_new   text;
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'Choose 1 to 30 days'; end if;

  select * into v_claim from public.claims where id = p_claim for update;
  if not found then raise exception 'Gig not found'; end if;
  if v_claim.status not in ('checked_in','rejected','expired_missed') then
    raise exception 'This gig is not waiting for a video';
  end if;

  v_new := v_claim.status;
  if v_claim.status = 'expired_missed' then
    select status into v_last from public.submissions where claim_id = p_claim order by attempt desc limit 1;
    v_new := case when v_last = 'rejected' then 'rejected' else 'checked_in' end;
  end if;

  update public.claims
     set submit_deadline = greatest(coalesce(submit_deadline, now()), now()) + make_interval(days => p_days),
         status = v_new
   where id = p_claim;

  -- If the missed deadline is what closed their account, open it again.
  update public.profiles set status = 'active', closed_reason = null
   where id = v_claim.creator_id and status = 'closed' and closed_reason = 'missed_deadline';

  perform public.log_event((select auth.uid()), 'deadline_extended', 'claim', p_claim,
                           jsonb_build_object('days', p_days, 'reason', p_reason));
end;
$$;

create function public.admin_reset_code(p_claim uuid, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim public.claims;
  v_days  integer;
  v_code  text;
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  select * into v_claim from public.claims where id = p_claim for update;
  if not found then raise exception 'Gig not found'; end if;
  if v_claim.status <> 'accepted' then raise exception 'Only a code that has not been used yet can be reset'; end if;

  select visit_window_days into v_days from public.campaigns where id = v_claim.campaign_id;
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.claims where code = v_code);
  end loop;

  update public.claims
     set code = v_code, code_expires_at = now() + make_interval(days => v_days)
   where id = p_claim;

  perform public.log_event((select auth.uid()), 'code_reset', 'claim', p_claim,
                           jsonb_build_object('reason', p_reason));
  return v_code;
end;
$$;

create function public.admin_adjust_points(p_creator uuid, p_delta integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 5 then raise exception 'Adjust by 1 to 5 points'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  if not exists (select 1 from public.profiles where id = p_creator and role = 'creator') then
    raise exception 'Creator not found';
  end if;

  insert into public.point_events (creator_id, delta, reason, created_by)
  values (p_creator, p_delta, 'admin_adjust', (select auth.uid()));

  perform public.log_event((select auth.uid()), 'points_adjusted', 'profile', p_creator,
                           jsonb_build_object('delta', p_delta, 'reason', p_reason));
end;
$$;

create function public.admin_set_campaign_status(p_campaign uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.campaigns;
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  if p_status not in ('paused','live','closed') then raise exception 'Unknown status'; end if;
  select * into v from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'Gig not found'; end if;
  if p_status = 'live' and (v.approved_at is null or v.status not in ('paused')) then
    raise exception 'Only a paused, approved gig can be resumed';
  end if;
  update public.campaigns set status = p_status where id = p_campaign;
  perform public.log_event((select auth.uid()), 'gig_' || p_status, 'campaign', p_campaign, null);
end;
$$;

revoke execute on function
  public.admin_extend_deadline(uuid, integer, text),
  public.admin_reset_code(uuid, text),
  public.admin_adjust_points(uuid, integer, text),
  public.admin_set_campaign_status(uuid, text)
from public, anon;
grant execute on function
  public.admin_extend_deadline(uuid, integer, text),
  public.admin_reset_code(uuid, text),
  public.admin_adjust_points(uuid, integer, text),
  public.admin_set_campaign_status(uuid, text)
to authenticated;
