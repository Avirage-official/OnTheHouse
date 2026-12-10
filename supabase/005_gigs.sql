-- ============================================================
-- 005  GIGS: photos, areas, tags, cost-share, applications
-- Run once in the Supabase SQL editor (after 004_onboarding.sql).
-- A creator now APPLIES. The venue accepts, declines, or changes the terms.
-- The 7-day code is issued only when both sides have agreed.
-- Money is never handled here: any amount is paid at the venue.
-- ============================================================

-- ---------- 1. Gig details ----------
alter table public.campaigns
  add column area              text,
  add column tags              text[]  not null default '{}',
  add column creator_pays_sgd  integer not null default 0 check (creator_pays_sgd between 0 and 1000),
  add column normal_price_sgd  integer check (normal_price_sgd between 0 and 5000),
  add column must_include      text[]  not null default '{}',
  add column avoid             text[]  not null default '{}',
  add column early_access_until timestamptz,
  add constraint campaigns_tags_max check (cardinality(tags) <= 3),
  add constraint campaigns_lists_max check (cardinality(must_include) <= 6 and cardinality(avoid) <= 6);

alter table public.venues add column hours text;
grant update (hours) on public.venues to authenticated;

grant insert (area, tags, creator_pays_sgd, normal_price_sgd, must_include, avoid) on public.campaigns to authenticated;
grant update (area, tags, creator_pays_sgd, normal_price_sgd, must_include, avoid) on public.campaigns to authenticated;

-- ---------- 2. Settings ----------
insert into public.app_settings (key, int_value) values
  ('early_access_hours', 24),       -- paid creators see a new gig this many hours before free creators
  ('application_reply_hours', 48),  -- how long a venue (or creator) has to answer
  ('max_open_applications', 5)      -- applications a creator may have waiting at once
on conflict (key) do nothing;

-- ---------- 3. Gig photos (1 to 5 per gig) ----------
create table public.gig_photos (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  path        text not null,
  position    integer not null check (position between 1 and 5),
  created_at  timestamptz not null default now(),
  unique (campaign_id, position)
);
create index gig_photos_campaign_idx on public.gig_photos (campaign_id, position);
alter table public.gig_photos enable row level security;

create policy "see photos of visible gigs" on public.gig_photos
  for select to authenticated
  using (campaign_id in (select id from public.campaigns));
create policy "venue managers manage own gig photos" on public.gig_photos
  for all to authenticated
  using (campaign_id in (select id from public.campaigns where venue_id in (select public.my_managed_venue_ids())))
  with check (campaign_id in (select id from public.campaigns where venue_id in (select public.my_managed_venue_ids())));
create policy "admin manages gig photos" on public.gig_photos
  for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
grant select, insert, update, delete on public.gig_photos to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gig-photos', 'gig-photos', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "signed-in users see gig photos" on storage.objects
  for select to authenticated using (bucket_id = 'gig-photos');
create policy "venue managers add gig photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'gig-photos' and (
    public.is_super_admin() or (storage.foldername(name))[1] in (
      select id::text from public.campaigns where venue_id in (select public.my_managed_venue_ids()))));
create policy "venue managers replace gig photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'gig-photos' and (
    public.is_super_admin() or (storage.foldername(name))[1] in (
      select id::text from public.campaigns where venue_id in (select public.my_managed_venue_ids()))));
create policy "venue managers remove gig photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'gig-photos' and (
    public.is_super_admin() or (storage.foldername(name))[1] in (
      select id::text from public.campaigns where venue_id in (select public.my_managed_venue_ids()))));

-- ---------- 4. Gig rules: photo needed, changes re-trigger approval, early access ----------
create or replace function public.campaigns_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null then return new; end if;   -- server code and the SQL editor
  if new.status in ('pending','live')
     and not exists (select 1 from public.gig_photos where campaign_id = new.id) then
    raise exception 'Add at least one photo before sending a gig for approval';
  end if;
  if public.is_super_admin() then
    if tg_op = 'INSERT' and new.status = 'live' and new.approved_at is null then
      new.approved_at := now();
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.approved_at is not null and (
       new.brief is distinct from old.brief
    or new.offer is distinct from old.offer
    or new.visit_window_days is distinct from old.visit_window_days
    or new.submit_window_days is distinct from old.submit_window_days
    or new.video_min_seconds is distinct from old.video_min_seconds
    or new.video_max_seconds is distinct from old.video_max_seconds
    or new.creator_pays_sgd is distinct from old.creator_pays_sgd
    or new.must_include is distinct from old.must_include
    or new.avoid is distinct from old.avoid
  ) then
    new.approved_at := null;
    if new.status = 'live' then new.status := 'pending'; end if;
  end if;
  return new;
end;
$$;
-- (a gig being inserted has no photos yet, so a venue saves it as a draft first)

create function public.campaigns_early_access()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'live' and new.early_access_until is null
     and (tg_op = 'INSERT' or old.status is distinct from 'live') then
    new.early_access_until := now() + make_interval(
      hours => coalesce((select int_value from public.app_settings where key = 'early_access_hours'), 24));
  end if;
  return new;
end;
$$;
create trigger campaigns_early_access_trg
  before insert or update on public.campaigns
  for each row execute function public.campaigns_early_access();

-- ---------- 5. Applications on claims ----------
alter table public.claims
  alter column code drop not null,
  alter column code_expires_at drop not null,
  add column request_note           text check (char_length(request_note) <= 300),
  add column extra_offer_sgd        integer check (extra_offer_sgd between 0 and 1000),
  add column venue_note             text check (char_length(venue_note) <= 300),
  add column counter_pays_sgd       integer check (counter_pays_sgd between 0 and 1000),
  add column final_creator_pays_sgd integer check (final_creator_pays_sgd between 0 and 2000),
  add column applied_at             timestamptz,
  add column application_expires_at timestamptz,
  add column decided_at             timestamptz;

alter table public.claims drop constraint claims_status_check;
alter table public.claims add constraint claims_status_check
  check (status in ('applied','countered','declined','withdrawn','expired_application',
                    'accepted','checked_in','submitted','approved','rejected',
                    'expired_unused','expired_missed','cancelled'));

-- Only applications that went nowhere free up the "one live claim" rule.
drop index public.claims_one_live_per_creator;
create unique index claims_one_live_per_creator
  on public.claims (campaign_id, creator_id)
  where status not in ('expired_unused','cancelled','declined','withdrawn','expired_application');

-- A slot is held from acceptance onward.
create function public.holding_statuses() returns text[]
language sql immutable as $$
  select array['accepted','checked_in','submitted','approved','rejected','expired_missed']
$$;

-- ---------- 6. Limits shown to the creator now count real gigs only ----------
create or replace function public.my_limits()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tier text;
  v_free integer;
  v_max  integer;
  v_open integer;
  v_used integer;
begin
  select tier into v_tier from public.profiles where id = v_uid;
  select coalesce((select int_value from public.app_settings where key = 'free_gigs_per_month'), 2),
         coalesce((select int_value from public.app_settings where key = 'max_open_gigs'), 3)
    into v_free, v_max;
  select count(*) into v_open from public.claims
   where creator_id = v_uid and status in ('accepted','checked_in','submitted','rejected');
  select count(*) into v_used from public.claims
   where creator_id = v_uid and status = any (public.holding_statuses())
     and accepted_at >= (date_trunc('month', now() at time zone 'Asia/Singapore') at time zone 'Asia/Singapore');
  return jsonb_build_object(
    'tier', v_tier,
    'gigs_this_month', v_used,
    'free_gigs_per_month', case when v_tier = 'free' then v_free else null end,
    'open_gigs', v_open,
    'max_open_gigs', v_max
  );
end;
$$;

-- ---------- 7. Internals ----------
-- Checks the creator can still take a gig, and the gig still has room. Raises if not.
create function public._check_can_hold(p_creator uuid, p_campaign uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prof public.profiles;
  v_camp public.campaigns;
  v_free integer; v_max integer; v_open integer; v_used integer; v_taken integer;
begin
  select * into v_prof from public.profiles where id = p_creator;
  if v_prof.role is distinct from 'creator' or v_prof.status <> 'active' then
    raise exception 'This account cannot take gigs';
  end if;
  if v_prof.onboarded_at is null then raise exception 'Finish setting up your profile first'; end if;

  select coalesce((select int_value from public.app_settings where key = 'free_gigs_per_month'), 2),
         coalesce((select int_value from public.app_settings where key = 'max_open_gigs'), 3)
    into v_free, v_max;
  select count(*) into v_open from public.claims
   where creator_id = p_creator and status in ('accepted','checked_in','submitted','rejected');
  if v_open >= v_max then raise exception 'Finish one of your open gigs before taking another'; end if;
  if v_prof.tier = 'free' then
    select count(*) into v_used from public.claims
     where creator_id = p_creator and status = any (public.holding_statuses())
       and accepted_at >= (date_trunc('month', now() at time zone 'Asia/Singapore') at time zone 'Asia/Singapore');
    if v_used >= v_free then
      raise exception 'You have used your free gigs this month. Upgrade for unlimited gigs.';
    end if;
  end if;

  select * into v_camp from public.campaigns where id = p_campaign;
  select count(*) into v_taken from public.claims
   where campaign_id = p_campaign and status = any (public.holding_statuses());
  if v_taken >= v_camp.slots_total then raise exception 'This gig is full'; end if;
end;
$$;

-- Both sides have agreed: issue the code and start the 7-day visit window.
create function public._issue_code(p_claim uuid, p_pays integer)
returns public.claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim public.claims;
  v_camp  public.campaigns;
  v_code  text;
begin
  select * into v_claim from public.claims where id = p_claim for update;
  select * into v_camp from public.campaigns where id = v_claim.campaign_id for update;
  perform public._check_can_hold(v_claim.creator_id, v_claim.campaign_id);
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.claims where code = v_code);
  end loop;
  update public.claims
     set status = 'accepted', code = v_code,
         code_expires_at = now() + make_interval(days => v_camp.visit_window_days),
         accepted_at = now(), decided_at = now(), final_creator_pays_sgd = p_pays,
         application_expires_at = null
   where id = p_claim
   returning * into v_claim;
  return v_claim;
end;
$$;

-- ---------- 8. What creators call ----------
-- Replaces claim_gig: a creator no longer gets a code on their own.
drop function public.claim_gig(uuid, boolean);

create function public.apply_gig(
  p_campaign uuid, p_rights_accepted boolean,
  p_note text default null, p_extra_sgd integer default null)
returns public.claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_prof public.profiles;
  v_camp public.campaigns;
  v_waiting integer; v_max_apps integer; v_hours integer;
  v_claim public.claims;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  select * into v_prof from public.profiles where id = v_uid;
  if v_prof.role is distinct from 'creator' or v_prof.status <> 'active' then
    raise exception 'This account cannot take gigs';
  end if;
  if v_prof.onboarded_at is null then raise exception 'Finish setting up your profile first'; end if;
  if not coalesce(p_rights_accepted, false) then
    raise exception 'Tick the box to agree the venue can repost your video';
  end if;

  select * into v_camp from public.campaigns where id = p_campaign;
  if not found or v_camp.status <> 'live'
     or (v_camp.opens_at is not null and now() < v_camp.opens_at)
     or (v_camp.closes_at is not null and now() > v_camp.closes_at)
     or not exists (select 1 from public.venues v where v.id = v_camp.venue_id and v.status = 'active')
     or (v_prof.tier = 'free' and v_camp.early_access_until is not null and now() < v_camp.early_access_until)
  then
    raise exception 'This gig is not open';
  end if;

  perform public._check_can_hold(v_uid, p_campaign);

  v_max_apps := coalesce((select int_value from public.app_settings where key = 'max_open_applications'), 5);
  select count(*) into v_waiting from public.claims
   where creator_id = v_uid and status in ('applied','countered');
  if v_waiting >= v_max_apps then
    raise exception 'You have % applications waiting. Wait for a reply or withdraw one.', v_max_apps;
  end if;

  v_hours := coalesce((select int_value from public.app_settings where key = 'application_reply_hours'), 48);
  insert into public.claims (
    campaign_id, creator_id, status, expectations_version, expectations_snapshot, rights_accepted_at,
    request_note, extra_offer_sgd, final_creator_pays_sgd, applied_at, application_expires_at)
  values (
    p_campaign, v_uid, 'applied', v_camp.expectations_version, v_camp.brief, now(),
    nullif(trim(p_note), ''), p_extra_sgd, v_camp.creator_pays_sgd, now(),
    now() + make_interval(hours => v_hours))
  returning * into v_claim;

  perform public.log_event(v_uid, 'gig_applied', 'claim', v_claim.id,
                           jsonb_build_object('campaign', p_campaign, 'extra_sgd', p_extra_sgd));
  return v_claim;
exception
  when unique_violation then raise exception 'You already applied for, or hold, this gig';
end;
$$;

create function public.withdraw_application(p_claim uuid)
returns public.claims
language plpgsql
security definer
set search_path = public
as $$
declare v_claim public.claims;
begin
  update public.claims set status = 'withdrawn', decided_at = now(), application_expires_at = null
   where id = p_claim and creator_id = (select auth.uid()) and status in ('applied','countered')
   returning * into v_claim;
  if not found then raise exception 'Nothing to withdraw'; end if;
  perform public.log_event((select auth.uid()), 'application_withdrawn', 'claim', p_claim, null);
  return v_claim;
end;
$$;

-- The creator answers the venue's changed terms.
create function public.answer_counter(p_claim uuid, p_accept boolean)
returns public.claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_claim public.claims;
begin
  select * into v_claim from public.claims
   where id = p_claim and creator_id = v_uid and status = 'countered' for update;
  if not found then raise exception 'Nothing to answer'; end if;
  if v_claim.application_expires_at is not null and now() > v_claim.application_expires_at then
    raise exception 'This offer has expired';
  end if;
  if p_accept then
    v_claim := public._issue_code(p_claim, v_claim.counter_pays_sgd);
    perform public.log_event(v_uid, 'counter_accepted', 'claim', p_claim, null);
  else
    update public.claims set status = 'withdrawn', decided_at = now(), application_expires_at = null
     where id = p_claim returning * into v_claim;
    perform public.log_event(v_uid, 'counter_declined', 'claim', p_claim, null);
  end if;
  return v_claim;
end;
$$;

-- ---------- 9. What venues call ----------
-- p_decision: 'accept', 'decline' or 'counter' (counter needs p_creator_pays).
create function public.venue_decide(
  p_claim uuid, p_decision text, p_note text default null, p_creator_pays integer default null)
returns public.claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_claim public.claims;
  v_camp  public.campaigns;
  v_hours integer;
begin
  select * into v_claim from public.claims where id = p_claim for update;
  if not found then raise exception 'Application not found'; end if;
  select * into v_camp from public.campaigns where id = v_claim.campaign_id;
  if not (public.is_super_admin() or v_camp.venue_id in (select public.my_managed_venue_ids())) then
    raise exception 'Not allowed';
  end if;
  if v_claim.status <> 'applied' then raise exception 'This application is not waiting for a reply'; end if;
  if v_claim.application_expires_at is not null and now() > v_claim.application_expires_at then
    raise exception 'This application has expired';
  end if;

  if p_decision = 'accept' then
    v_claim := public._issue_code(p_claim, v_camp.creator_pays_sgd + coalesce(v_claim.extra_offer_sgd, 0));
    update public.claims set venue_note = nullif(trim(p_note), '') where id = p_claim returning * into v_claim;
  elsif p_decision = 'decline' then
    update public.claims set status = 'declined', venue_note = nullif(trim(p_note), ''),
           decided_at = now(), application_expires_at = null
     where id = p_claim returning * into v_claim;
  elsif p_decision = 'counter' then
    if p_creator_pays is null or p_creator_pays < 0 then raise exception 'Enter the amount the creator would pay'; end if;
    v_hours := coalesce((select int_value from public.app_settings where key = 'application_reply_hours'), 48);
    update public.claims set status = 'countered', counter_pays_sgd = p_creator_pays,
           venue_note = nullif(trim(p_note), ''),
           application_expires_at = now() + make_interval(hours => v_hours)
     where id = p_claim returning * into v_claim;
  else
    raise exception 'Unknown decision';
  end if;

  perform public.log_event(v_uid, 'application_' || p_decision, 'claim', p_claim, null);
  return v_claim;
end;
$$;

-- The applicant as a venue should see them: no email, no phone.
create function public.applicant_card(p_claim uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
begin
  select c.id, c.status, c.request_note, c.extra_offer_sgd, c.application_expires_at,
         g.venue_id, p.id as pid, p.full_name, p.handle, p.avatar_path, p.bio, p.city,
         p.instagram, p.tiktok, p.interests, p.points
    into r
    from public.claims c
    join public.campaigns g on g.id = c.campaign_id
    join public.profiles p on p.id = c.creator_id
   where c.id = p_claim;
  if not found then raise exception 'Application not found'; end if;
  if not (public.is_reviewer() or r.venue_id in (select public.my_venue_ids())) then
    raise exception 'Not allowed';
  end if;
  return jsonb_build_object(
    'claim_id', r.id, 'status', r.status, 'request_note', r.request_note,
    'extra_offer_sgd', r.extra_offer_sgd, 'expires_at', r.application_expires_at,
    'name', r.full_name, 'handle', r.handle, 'avatar_path', r.avatar_path, 'bio', r.bio, 'city', r.city,
    'instagram', r.instagram, 'tiktok', r.tiktok, 'interests', r.interests, 'points', r.points,
    'approved_videos', (select count(*) from public.claims x where x.creator_id = r.pid and x.status = 'approved'));
end;
$$;

-- ---------- 10. What creators browse ----------
-- Live gigs this creator may see now, with spots left and their own status.
-- Free creators see a new gig after the early-access hours; paid creators see it at once.
create function public.gigs_feed(p_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row order by (row->>'created_at') desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', g.id, 'title', g.title, 'offer', g.offer, 'brief', g.brief,
      'area', g.area, 'tags', g.tags, 'created_at', g.created_at,
      'video_min_seconds', g.video_min_seconds, 'video_max_seconds', g.video_max_seconds,
      'creator_pays_sgd', g.creator_pays_sgd, 'normal_price_sgd', g.normal_price_sgd,
      'must_include', g.must_include, 'avoid', g.avoid,
      'visit_window_days', g.visit_window_days, 'submit_window_days', g.submit_window_days,
      'venue_name', v.name, 'venue_address', v.address, 'venue_instagram', v.instagram_handle, 'venue_hours', v.hours,
      'spots_left', greatest(0, g.slots_total - (select count(*) from public.claims c
                      where c.campaign_id = g.id and c.status = any (public.holding_statuses()))),
      'photos', coalesce((select jsonb_agg(ph.path order by ph.position) from public.gig_photos ph where ph.campaign_id = g.id), '[]'::jsonb),
      'my_status', (select c.status from public.claims c
                     where c.campaign_id = g.id and c.creator_id = (select auth.uid())
                       and c.status not in ('expired_unused','cancelled','declined','withdrawn','expired_application')
                     limit 1)
    ) as row
    from public.campaigns g
    join public.venues v on v.id = g.venue_id and v.status = 'active'
    where g.status = 'live'
      and (p_id is null or g.id = p_id)
      and (g.opens_at is null or now() >= g.opens_at)
      and (g.closes_at is null or now() <= g.closes_at)
      and (g.early_access_until is null or now() >= g.early_access_until
           or exists (select 1 from public.profiles me where me.id = (select auth.uid()) and me.tier = 'paid'))
  ) s
$$;

-- Applications waiting too long are closed with no penalty. Called with the other cleanup.
create function public.expire_applications()
returns void
language sql
security definer
set search_path = public
as $$
  update public.claims set status = 'expired_application', decided_at = now()
   where status in ('applied','countered') and application_expires_at < now();
$$;

-- ---------- 11. Permissions ----------
revoke execute on function
  public.apply_gig(uuid, boolean, text, integer),
  public.withdraw_application(uuid),
  public.answer_counter(uuid, boolean),
  public.venue_decide(uuid, text, text, integer),
  public.applicant_card(uuid),
  public.gigs_feed(uuid),
  public.holding_statuses()
from public, anon;
grant execute on function
  public.apply_gig(uuid, boolean, text, integer),
  public.withdraw_application(uuid),
  public.answer_counter(uuid, boolean),
  public.venue_decide(uuid, text, text, integer),
  public.applicant_card(uuid),
  public.gigs_feed(uuid)
to authenticated;
revoke execute on function public._check_can_hold(uuid, uuid) from public, anon, authenticated;
revoke execute on function public._issue_code(uuid, integer) from public, anon, authenticated;
revoke execute on function public.expire_applications() from public, anon, authenticated;
grant execute on function public.holding_statuses() to authenticated;
