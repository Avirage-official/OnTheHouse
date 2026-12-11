-- OnTheHouse schema v1
-- Run this whole file once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to read top to bottom. Sections:
--   1. Accounts          2. Venues and staff     3. Gigs (campaigns)
--   4. Claims            5. Submissions          6. Points ledger and audit log
--   7. Row level security                        8. Game rules as functions
--   9. Storage (videos)
-- The 15-minute cleanup job lives in supabase/cron.sql. Run it as a second step.

-- ============================================================
-- 1. ACCOUNTS
-- ============================================================

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  role          text not null default 'creator'
                check (role in ('creator','super_admin','reviewer','venue_manager','waiter')),
  status        text not null default 'active'
                check (status in ('active','suspended','closed')),
  email         text,
  full_name     text,
  handle        text,
  points        integer not null default 0,
  tier          text not null default 'free' check (tier in ('free','paid')),
  stripe_customer_id text,
  closed_reason text,
  created_at    timestamptz not null default now()
);

-- Every new sign-up becomes a creator. The role is NEVER read from what the
-- user typed, so nobody can sign themselves up as an admin.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, handle)
  values (
    new.id,
    new.email,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
    left(coalesce(new.raw_user_meta_data ->> 'handle', ''), 60)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Who is the caller? Only active accounts have a role.
create function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles
  where id = (select auth.uid()) and status = 'active'
$$;

-- Staff roles must have signed in with the second step (authenticator app).
-- To test before the 2FA screen exists, change 'aal2' to 'aal1' here, then change it back.
create function public.has_mfa()
returns boolean
language sql
stable
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
$$;

create function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_app_role() = 'super_admin' and public.has_mfa()
$$;

create function public.is_reviewer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_app_role() in ('super_admin','reviewer') and public.has_mfa()
$$;

-- ============================================================
-- 2. VENUES AND STAFF
-- ============================================================

create table public.venues (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  slug             text not null unique,
  address          text,
  instagram_handle text,
  status           text not null default 'active'
                   check (status in ('pending','active','paused','closed')),
  plan             text not null default 'pay_per_video'
                   check (plan in ('pay_per_video','monthly')),
  stripe_customer_id text,
  created_at       timestamptz not null default now()
);

-- Links waiter and manager accounts to the venue they work at.
create table public.venue_staff (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  venue_id   uuid not null references public.venues (id) on delete cascade,
  staff_role text not null default 'waiter' check (staff_role in ('waiter','manager')),
  created_at timestamptz not null default now(),
  primary key (user_id, venue_id)
);

create function public.my_venue_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select vs.venue_id
  from public.venue_staff vs
  join public.profiles p on p.id = vs.user_id
  where vs.user_id = (select auth.uid()) and p.status = 'active'
$$;

-- Venues the caller manages (owners), as opposed to waiters.
create function public.my_managed_venue_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select vs.venue_id
  from public.venue_staff vs
  join public.profiles p on p.id = vs.user_id
  where vs.user_id = (select auth.uid()) and vs.staff_role = 'manager' and p.status = 'active'
$$;

-- ============================================================
-- 3. GIGS (campaigns)
-- ============================================================

create table public.campaigns (
  id                   uuid primary key default gen_random_uuid(),
  venue_id             uuid not null references public.venues (id) on delete restrict,
  title                text not null,
  offer                text not null,            -- what the creator receives
  brief                text not null,            -- the expectations they accept
  expectations_version integer not null default 1,
  video_min_seconds    integer,
  video_max_seconds    integer,
  slots_total          integer not null check (slots_total > 0),
  visit_window_days    integer not null default 7  check (visit_window_days > 0),
  submit_window_days   integer not null default 14 check (submit_window_days > 0),
  opens_at             timestamptz,
  closes_at            timestamptz,
  status               text not null default 'draft'
                       check (status in ('draft','pending','live','paused','closed')),
  approved_at          timestamptz,              -- set when a super admin approves the gig
  created_by           uuid references public.profiles (id) default auth.uid(),
  created_at           timestamptz not null default now(),
  check (video_max_seconds is null or video_min_seconds is null
         or video_max_seconds >= video_min_seconds)
);

-- Editing the brief bumps the version, so we always know which one was accepted.
create function public.bump_expectations_version()
returns trigger
language plpgsql
as $$
begin
  if new.brief is distinct from old.brief then
    new.expectations_version := old.expectations_version + 1;
  end if;
  return new;
end;
$$;

create trigger campaigns_bump_version
  before update on public.campaigns
  for each row execute function public.bump_expectations_version();

-- Venue owners can write their own gigs, but a gig only goes live once a super
-- admin approves it. If an owner changes the brief, offer, windows or video
-- length of an approved gig, it drops back to 'pending' for another look.
create function public.campaigns_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null then return new; end if;   -- server code and the SQL editor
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
  ) then
    new.approved_at := null;
    if new.status = 'live' then new.status := 'pending'; end if;
  end if;
  return new;
end;
$$;

create trigger campaigns_guard_trg
  before insert or update on public.campaigns
  for each row execute function public.campaigns_guard();

-- Numbers you may want to tune without touching code.
create table public.app_settings (
  key       text primary key,
  int_value integer not null
);
insert into public.app_settings (key, int_value) values
  ('free_gigs_per_month', 2),   -- gigs a free creator may take per calendar month (Singapore time)
  ('max_open_gigs', 3);         -- gigs any creator may hold at once (accepted, filming or in review)

-- ============================================================
-- 4. CLAIMS (a creator accepting a gig)
-- ============================================================
-- accepted      code issued, waiting for the visit
-- checked_in    waiter tapped start, 14-day clock running
-- submitted     video waiting for review
-- approved      done, +1 point
-- rejected      sent back with a note, creator can resubmit before the deadline
-- expired_unused  never visited in time (no penalty, slot reopens)
-- expired_missed  checked in but never delivered (account closed)
-- cancelled     withdrawn by an admin

create table public.claims (
  id                    uuid primary key default gen_random_uuid(),
  campaign_id           uuid not null references public.campaigns (id) on delete restrict,
  creator_id            uuid not null references public.profiles (id) on delete restrict,
  code                  text not null unique,
  status                text not null default 'accepted'
                        check (status in ('accepted','checked_in','submitted','approved',
                                          'rejected','expired_unused','expired_missed','cancelled')),
  accepted_at           timestamptz not null default now(),
  code_expires_at       timestamptz not null,
  checked_in_at         timestamptz,
  checked_in_by         uuid references public.profiles (id),
  submit_deadline       timestamptz,
  expectations_version  integer not null,
  expectations_snapshot text not null,          -- the exact brief they agreed to
  rights_accepted_at    timestamptz not null,   -- agreed the venue may repost the video
  created_at            timestamptz not null default now()
);

-- One live claim per creator per gig. A code that expired unused can be claimed again.
create unique index claims_one_live_per_creator
  on public.claims (campaign_id, creator_id)
  where status not in ('expired_unused','cancelled');

create index claims_creator_idx on public.claims (creator_id);
create index claims_campaign_idx on public.claims (campaign_id);
create index claims_code_expiry_idx on public.claims (status, code_expires_at);
create index claims_deadline_idx on public.claims (status, submit_deadline);

-- ============================================================
-- 5. SUBMISSIONS (each video attempt)
-- ============================================================

create table public.submissions (
  id           uuid primary key default gen_random_uuid(),
  claim_id     uuid not null references public.claims (id) on delete restrict,
  attempt      integer not null,
  video_path   text not null,                   -- path inside the 'videos' storage bucket
  status       text not null default 'pending'
               check (status in ('pending','approved','rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_by  uuid references public.profiles (id),
  reviewed_at  timestamptz,
  reason_code  text,                            -- preset chip, e.g. lighting, audio, off_brief
  note         text,                            -- required when rejecting
  no_penalty   boolean not null default false,  -- rejected, but not the creator's fault
  unique (claim_id, attempt)
);

create index submissions_status_idx on public.submissions (status, submitted_at);

-- ============================================================
-- 6. POINTS LEDGER AND AUDIT LOG
-- ============================================================

create table public.point_events (
  id            bigint generated always as identity primary key,
  creator_id    uuid not null references public.profiles (id) on delete restrict,
  claim_id      uuid references public.claims (id),
  submission_id uuid references public.submissions (id),
  delta         integer not null,
  reason        text not null,
  created_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now()
);

create index point_events_creator_idx on public.point_events (creator_id, created_at desc);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  actor_id   uuid,
  action     text not null,
  entity     text not null,
  entity_id  uuid,
  detail     jsonb,
  created_at timestamptz not null default now()
);

create function public.log_event(p_actor uuid, p_action text, p_entity text, p_entity_id uuid, p_detail jsonb default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (p_actor, p_action, p_entity, p_entity_id, p_detail)
$$;

-- Every points change updates the total. At -5 the account is suspended and
-- waits for a person to confirm closing it.
create function public.apply_point_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_points integer;
  v_status text;
begin
  update public.profiles
     set points = points + new.delta
   where id = new.creator_id
  returning points, status into v_points, v_status;

  if new.delta < 0 and v_points <= -5 and v_status = 'active' then
    update public.profiles
       set status = 'suspended', closed_reason = 'score_minus_5'
     where id = new.creator_id;
    perform public.log_event(null, 'account_suspended', 'profile', new.creator_id,
                             jsonb_build_object('reason', 'score_minus_5', 'points', v_points));
  end if;
  return new;
end;
$$;

create trigger point_events_apply
  after insert on public.point_events
  for each row execute function public.apply_point_event();

-- ============================================================
-- 7. ROW LEVEL SECURITY
-- ============================================================
-- Nothing is readable or writable unless a policy below allows it.
-- Creators can never write claims, submissions or points directly: they go
-- through the functions in section 8.

alter table public.profiles      enable row level security;
alter table public.venues        enable row level security;
alter table public.venue_staff   enable row level security;
alter table public.campaigns     enable row level security;
alter table public.claims        enable row level security;
alter table public.submissions   enable row level security;
alter table public.point_events  enable row level security;
alter table public.audit_log     enable row level security;
alter table public.app_settings  enable row level security;

-- Table privileges: the logged-out role gets nothing at all.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- Logged-in users: read only, except a few tables admins manage through policies.
revoke insert, update, delete on all tables in schema public from authenticated;
-- People can edit only their own name and handle. Never role, status, tier or points.
grant update (full_name, handle) on public.profiles to authenticated;
-- Venues: owners edit their details. Status and plan change only through admin functions.
grant insert, delete on public.venues to authenticated;
grant update (name, address, instagram_handle) on public.venues to authenticated;
grant insert, update, delete on public.venue_staff to authenticated;
-- Gigs: owners and admins write these columns. Approval is set only by admin_approve_campaign.
grant insert (venue_id, title, offer, brief, video_min_seconds, video_max_seconds, slots_total,
              visit_window_days, submit_window_days, opens_at, closes_at, status)
  on public.campaigns to authenticated;
grant update (title, offer, brief, video_min_seconds, video_max_seconds, slots_total,
              visit_window_days, submit_window_days, opens_at, closes_at, status)
  on public.campaigns to authenticated;
grant delete on public.campaigns to authenticated;
grant insert, update, delete on public.app_settings to authenticated;

-- profiles
create policy "see own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "reviewers see all profiles" on public.profiles
  for select to authenticated using (public.is_reviewer());
create policy "edit own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- venues
create policy "see active venues and own venue" on public.venues
  for select to authenticated
  using (status = 'active' or public.is_reviewer() or id in (select public.my_venue_ids()));
create policy "admin manages venues" on public.venues
  for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy "owners edit own venue" on public.venues
  for update to authenticated
  using (id in (select public.my_managed_venue_ids()))
  with check (id in (select public.my_managed_venue_ids()));

-- venue_staff
create policy "see own staff rows" on public.venue_staff
  for select to authenticated using (user_id = (select auth.uid()));
create policy "admin sees staff" on public.venue_staff
  for select to authenticated using (public.is_reviewer());
create policy "admin manages staff" on public.venue_staff
  for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- campaigns
create policy "see live gigs" on public.campaigns
  for select to authenticated
  using (
    (status = 'live' and exists (
        select 1 from public.venues v
        where v.id = campaigns.venue_id and v.status = 'active'))
    or public.is_reviewer()
    or venue_id in (select public.my_venue_ids())
  );
create policy "admin manages gigs" on public.campaigns
  for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy "owners create gigs" on public.campaigns
  for insert to authenticated
  with check (venue_id in (select public.my_managed_venue_ids()) and status in ('draft','pending'));
create policy "owners edit own gigs" on public.campaigns
  for update to authenticated
  using (venue_id in (select public.my_managed_venue_ids()))
  with check (
    venue_id in (select public.my_managed_venue_ids())
    and (status in ('draft','pending','paused','closed')
         or (status = 'live' and approved_at is not null))
  );
create policy "owners delete draft gigs" on public.campaigns
  for delete to authenticated
  using (venue_id in (select public.my_managed_venue_ids()) and status = 'draft');

-- claims (read only from the app)
create policy "creator sees own claims" on public.claims
  for select to authenticated using (creator_id = (select auth.uid()));
create policy "reviewers see all claims" on public.claims
  for select to authenticated using (public.is_reviewer());
create policy "venue staff see claims for their venue" on public.claims
  for select to authenticated
  using (campaign_id in (
    select id from public.campaigns where venue_id in (select public.my_venue_ids())));

-- submissions (read only from the app)
create policy "creator sees own submissions" on public.submissions
  for select to authenticated
  using (claim_id in (select id from public.claims where creator_id = (select auth.uid())));
create policy "reviewers see all submissions" on public.submissions
  for select to authenticated using (public.is_reviewer());
create policy "venue managers see approved videos" on public.submissions
  for select to authenticated
  using (
    status = 'approved' and exists (
      select 1
      from public.claims c
      join public.campaigns g on g.id = c.campaign_id
      join public.venue_staff vs on vs.venue_id = g.venue_id
      where c.id = submissions.claim_id
        and vs.user_id = (select auth.uid())
        and vs.staff_role = 'manager'
    )
  );

-- points and audit
create policy "creator sees own points" on public.point_events
  for select to authenticated using (creator_id = (select auth.uid()));
create policy "reviewers see all points" on public.point_events
  for select to authenticated using (public.is_reviewer());
create policy "anyone signed in reads settings" on public.app_settings
  for select to authenticated using (true);
create policy "admin manages settings" on public.app_settings
  for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

create policy "super admin reads audit log" on public.audit_log
  for select to authenticated using (public.is_super_admin());

-- ============================================================
-- 8. GAME RULES AS FUNCTIONS
-- ============================================================
-- The app calls these with supabase.rpc('name', {...}). The checks live in the
-- database, so a modified browser cannot skip them.

-- Creator accepts a gig: gets a code. Needs the usage-rights tick.
create function public.claim_gig(p_campaign uuid, p_rights_accepted boolean)
returns public.claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_prof  public.profiles;
  v_camp  public.campaigns;
  v_taken integer;
  v_code  text;
  v_claim public.claims;
  v_free_limit integer;
  v_max_open   integer;
  v_open       integer;
  v_used       integer;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if v_prof.role is distinct from 'creator' or v_prof.status <> 'active' then
    raise exception 'This account cannot take gigs';
  end if;
  if v_prof.onboarded_at is null then
    raise exception 'Finish setting up your profile first';
  end if;
  if not coalesce(p_rights_accepted, false) then
    raise exception 'Tick the box to agree the venue can repost your video';
  end if;

  -- Limits: gigs held at once (everyone), and gigs per month (free tier only).
  select coalesce((select int_value from public.app_settings where key = 'free_gigs_per_month'), 2),
         coalesce((select int_value from public.app_settings where key = 'max_open_gigs'), 3)
    into v_free_limit, v_max_open;

  select count(*) into v_open from public.claims
   where creator_id = v_uid and status in ('accepted','checked_in','submitted','rejected');
  if v_open >= v_max_open then
    raise exception 'Finish one of your open gigs before taking another';
  end if;

  if v_prof.tier = 'free' then
    select count(*) into v_used from public.claims
     where creator_id = v_uid
       and status not in ('expired_unused','cancelled')
       and accepted_at >= (date_trunc('month', now() at time zone 'Asia/Singapore') at time zone 'Asia/Singapore');
    if v_used >= v_free_limit then
      raise exception 'You have used your free gigs this month. Upgrade for unlimited gigs.';
    end if;
  end if;

  -- Lock the gig row so two people cannot grab the last slot together.
  select * into v_camp from public.campaigns where id = p_campaign for update;
  if not found or v_camp.status <> 'live'
     or (v_camp.opens_at is not null and now() < v_camp.opens_at)
     or (v_camp.closes_at is not null and now() > v_camp.closes_at)
     or not exists (select 1 from public.venues v where v.id = v_camp.venue_id and v.status = 'active')
  then
    raise exception 'This gig is not open';
  end if;

  select count(*) into v_taken from public.claims
   where campaign_id = p_campaign and status not in ('expired_unused','cancelled');
  if v_taken >= v_camp.slots_total then
    raise exception 'This gig is full';
  end if;

  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.claims where code = v_code);
  end loop;

  insert into public.claims (
    campaign_id, creator_id, code, code_expires_at,
    expectations_version, expectations_snapshot, rights_accepted_at
  ) values (
    p_campaign, v_uid, v_code, now() + make_interval(days => v_camp.visit_window_days),
    v_camp.expectations_version, v_camp.brief, now()
  ) returning * into v_claim;

  perform public.log_event(v_uid, 'gig_claimed', 'claim', v_claim.id,
                           jsonb_build_object('campaign', p_campaign));
  return v_claim;
exception
  when unique_violation then
    raise exception 'You already have this gig';
end;
$$;

-- Waiter scans or types a code: shows who it is, changes nothing.
create function public.lookup_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  r record;
begin
  select c.id, c.status, c.code_expires_at, p.full_name, p.handle, p.status as creator_status,
         g.title, g.offer, g.venue_id
    into r
    from public.claims c
    join public.campaigns g on g.id = c.campaign_id
    join public.profiles p on p.id = c.creator_id
   where c.code = upper(trim(p_code));

  if not found then
    raise exception 'Code not valid at this venue';
  end if;
  if r.venue_id not in (select public.my_venue_ids()) then
    raise exception 'Code not valid at this venue';
  end if;

  return jsonb_build_object(
    'claim_id', r.id,
    'creator_name', r.full_name,
    'handle', r.handle,
    'gig', r.title,
    'offer', r.offer,
    'status', r.status,
    'code_expires_at', r.code_expires_at,
    'valid', r.status = 'accepted' and now() <= r.code_expires_at and r.creator_status = 'active'
  );
end;
$$;

-- Waiter taps start: the shoot begins and the creator's clock starts.
create function public.check_in(p_code text)
returns public.claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_claim public.claims;
  v_camp  public.campaigns;
  v_creator_status text;
begin
  select c.* into v_claim from public.claims c where c.code = upper(trim(p_code)) for update;
  if not found then raise exception 'Code not valid at this venue'; end if;

  select * into v_camp from public.campaigns where id = v_claim.campaign_id;
  if v_camp.venue_id not in (select public.my_venue_ids()) then
    raise exception 'Code not valid at this venue';
  end if;

  select status into v_creator_status from public.profiles where id = v_claim.creator_id;
  if v_creator_status <> 'active' then raise exception 'This creator account is not active'; end if;
  if v_claim.status <> 'accepted' then raise exception 'This code was already used or is no longer valid'; end if;
  if now() > v_claim.code_expires_at then raise exception 'This code has expired'; end if;

  update public.claims
     set status = 'checked_in',
         checked_in_at = now(),
         checked_in_by = v_uid,
         submit_deadline = now() + make_interval(days => v_camp.submit_window_days)
   where id = v_claim.id
  returning * into v_claim;

  perform public.log_event(v_uid, 'checked_in', 'claim', v_claim.id, null);
  return v_claim;
end;
$$;

-- Creator hands in a video. Upload the file to storage first, then call this.
create function public.submit_video(p_claim uuid, p_video_path text)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_claim   public.claims;
  v_attempt integer;
  v_sub     public.submissions;
begin
  select * into v_claim from public.claims where id = p_claim for update;
  if not found or v_claim.creator_id <> v_uid then raise exception 'Gig not found'; end if;
  if (select status from public.profiles where id = v_uid) <> 'active' then
    raise exception 'This account is not active';
  end if;
  if v_claim.status not in ('checked_in','rejected') then
    raise exception 'This gig is not waiting for a video';
  end if;
  if now() > v_claim.submit_deadline then raise exception 'The deadline has passed'; end if;
  if p_video_path not like v_uid::text || '/%' then raise exception 'Upload your own video file'; end if;

  select coalesce(max(attempt), 0) + 1 into v_attempt from public.submissions where claim_id = p_claim;

  insert into public.submissions (claim_id, attempt, video_path)
  values (p_claim, v_attempt, p_video_path)
  returning * into v_sub;

  update public.claims set status = 'submitted' where id = p_claim;
  perform public.log_event(v_uid, 'video_submitted', 'submission', v_sub.id,
                           jsonb_build_object('attempt', v_attempt));
  return v_sub;
end;
$$;

-- Reviewer approves (+1) or rejects (-1, or 0 if it was not the creator's fault).
-- A rejection always needs a note.
create function public.review_submission(
  p_submission uuid,
  p_approve    boolean,
  p_reason_code text default null,
  p_note        text default null,
  p_no_penalty  boolean default false
)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_sub   public.submissions;
  v_claim public.claims;
  v_delta integer;
begin
  if not public.is_reviewer() then raise exception 'Not allowed'; end if;

  select * into v_sub from public.submissions where id = p_submission for update;
  if not found then raise exception 'Submission not found'; end if;
  if v_sub.status <> 'pending' then raise exception 'Already reviewed'; end if;

  if not p_approve and coalesce(trim(p_note), '') = '' then
    raise exception 'Add a note so the creator knows what to fix';
  end if;

  select * into v_claim from public.claims where id = v_sub.claim_id for update;

  update public.submissions
     set status = case when p_approve then 'approved' else 'rejected' end,
         reviewed_by = v_uid,
         reviewed_at = now(),
         reason_code = p_reason_code,
         note = p_note,
         no_penalty = (not p_approve) and coalesce(p_no_penalty, false)
   where id = p_submission
  returning * into v_sub;

  if p_approve then
    v_delta := 1;
    update public.claims set status = 'approved' where id = v_claim.id;
  else
    v_delta := case when coalesce(p_no_penalty, false) then 0 else -1 end;
    -- If the review was slow, never let our delay cost the creator their chance
    -- to resubmit: they always get at least 3 days from the rejection.
    update public.claims
       set status = 'rejected',
           submit_deadline = greatest(submit_deadline, now() + interval '3 days')
     where id = v_claim.id;
  end if;

  insert into public.point_events (creator_id, claim_id, submission_id, delta, reason, created_by)
  values (v_claim.creator_id, v_claim.id, p_submission, v_delta,
          case when p_approve then 'approved'
               when coalesce(p_no_penalty, false) then 'rejected_no_penalty'
               else 'rejected' end,
          v_uid);

  perform public.log_event(v_uid, case when p_approve then 'approved' else 'rejected' end,
                           'submission', p_submission,
                           jsonb_build_object('delta', v_delta, 'reason', p_reason_code));
  return v_sub;
end;
$$;

-- Super admin reinstates, suspends or closes an account (e.g. after a -5 review).
-- Reinstating with p_reset_points = true wipes the score back to 0, so the
-- creator gets a clean start instead of being one slip from suspension.
create function public.admin_set_account_status(
  p_user         uuid,
  p_status       text,
  p_reason       text default null,
  p_reset_points boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_points integer;
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  if p_status not in ('active','suspended','closed') then raise exception 'Unknown status'; end if;

  update public.profiles
     set status = p_status,
         closed_reason = case when p_status = 'active' then null else p_reason end
   where id = p_user
  returning points into v_points;
  if not found then raise exception 'Account not found'; end if;

  if p_status = 'active' and p_reset_points and v_points <> 0 then
    insert into public.point_events (creator_id, delta, reason, created_by)
    values (p_user, -v_points, 'admin_reset', (select auth.uid()));
  end if;

  perform public.log_event((select auth.uid()), 'account_' || p_status, 'profile', p_user,
                           jsonb_build_object('reason', p_reason, 'reset_points', p_reset_points));
end;
$$;

-- What a creator can see about their own limits, for the app to show.
create function public.my_limits()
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
   where creator_id = v_uid and status not in ('expired_unused','cancelled')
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

-- A venue owner signs up: creates their venue (waiting for approval) and becomes its manager.
create function public.register_venue(
  p_name      text,
  p_slug      text,
  p_address   text default null,
  p_instagram text default null
)
returns public.venues
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_prof  public.profiles;
  v_slug  text := regexp_replace(lower(trim(p_slug)), '[^a-z0-9-]+', '-', 'g');
  v_venue public.venues;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  select * into v_prof from public.profiles where id = v_uid;
  if v_prof.status <> 'active' or v_prof.role not in ('creator','venue_manager') then
    raise exception 'This account cannot register a venue';
  end if;
  if v_prof.role = 'creator' and exists (select 1 from public.claims where creator_id = v_uid) then
    raise exception 'Creator accounts with gigs cannot become venue accounts. Use another email.';
  end if;
  if coalesce(trim(p_name), '') = '' or length(v_slug) < 3 then
    raise exception 'Enter a venue name and a short web name';
  end if;
  if exists (
    select 1 from public.venue_staff vs join public.venues v on v.id = vs.venue_id
    where vs.user_id = v_uid and v.status = 'pending'
  ) then
    raise exception 'Your venue is already waiting for approval';
  end if;

  insert into public.venues (name, slug, address, instagram_handle, status)
  values (trim(p_name), v_slug, p_address, p_instagram, 'pending')
  returning * into v_venue;

  update public.profiles set role = 'venue_manager' where id = v_uid and role = 'creator';
  insert into public.venue_staff (user_id, venue_id, staff_role) values (v_uid, v_venue.id, 'manager');

  perform public.log_event(v_uid, 'venue_registered', 'venue', v_venue.id, null);
  return v_venue;
exception
  when unique_violation then
    raise exception 'That web name is taken. Try another.';
end;
$$;

-- Super admin approves a venue (makes it visible) or pauses/closes it.
create function public.admin_set_venue_status(p_venue uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  if p_status not in ('pending','active','paused','closed') then raise exception 'Unknown status'; end if;
  update public.venues set status = p_status where id = p_venue;
  if not found then raise exception 'Venue not found'; end if;
  perform public.log_event((select auth.uid()), 'venue_' || p_status, 'venue', p_venue, null);
end;
$$;

-- Super admin approves a venue's gig and puts it live.
create function public.admin_approve_campaign(p_campaign uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  update public.campaigns
     set approved_at = coalesce(approved_at, now()), status = 'live'
   where id = p_campaign;
  if not found then raise exception 'Gig not found'; end if;
  perform public.log_event((select auth.uid()), 'gig_approved', 'campaign', p_campaign, null);
end;
$$;

-- Runs every 15 minutes (section 10):
--  * codes not used in time expire and the slot reopens (no penalty)
--  * checked-in creators who missed the deadline have their account closed
create function public.expire_overdue()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  update public.claims set status = 'expired_unused'
   where status = 'accepted' and code_expires_at < now();

  for r in
    update public.claims set status = 'expired_missed'
     where status in ('checked_in','rejected') and submit_deadline < now()
    returning id, creator_id
  loop
    update public.profiles
       set status = 'closed', closed_reason = 'missed_deadline'
     where id = r.creator_id and status <> 'closed';
    perform public.log_event(null, 'account_closed', 'profile', r.creator_id,
                             jsonb_build_object('reason', 'missed_deadline', 'claim', r.id));
  end loop;
end;
$$;

-- Who may call what. Logged-out visitors can call nothing.
revoke execute on all functions in schema public from public, anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- What a logged-in user may call.
grant execute on function
  public.claim_gig(uuid, boolean),
  public.lookup_code(text),
  public.check_in(text),
  public.submit_video(uuid, text),
  public.review_submission(uuid, boolean, text, text, boolean),
  public.admin_set_account_status(uuid, text, text, boolean),
  public.admin_set_venue_status(uuid, text),
  public.admin_approve_campaign(uuid),
  public.register_venue(text, text, text, text),
  public.my_limits(),
  public.my_managed_venue_ids(),
  public.current_app_role(),
  public.has_mfa(),
  public.is_super_admin(),
  public.is_reviewer(),
  public.my_venue_ids()
to authenticated;

-- Internal helpers: never callable from the browser.
revoke execute on function public.log_event(uuid, text, text, uuid, jsonb) from authenticated;
revoke execute on function public.expire_overdue() from authenticated;
revoke execute on function public.handle_new_user() from authenticated;
revoke execute on function public.apply_point_event() from authenticated;

-- Supabase's sign-up service must be allowed to run the new-user trigger,
-- otherwise every sign-up fails with "Database error saving new user".
grant execute on function public.handle_new_user() to supabase_auth_admin;

-- ============================================================
-- 9. STORAGE (private bucket for videos)
-- ============================================================
-- File size limit here is 50 MB so it works on any plan. Raise it if your plan allows.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/mp4','video/quicktime','video/webm'])
on conflict (id) do nothing;

-- Creators upload into a folder named after their own user id, and can read only their own files.
create policy "creators upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "creators read own videos" on storage.objects
  for select to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "reviewers read all videos" on storage.objects
  for select to authenticated
  using (bucket_id = 'videos' and public.is_reviewer());

-- Venue managers download approved videos through a server route that makes a
-- short-lived signed link, so there is no storage policy for them.

-- Super admin erases a closed account's personal data (history stays).
create function public.admin_erase_account(p_user uuid, p_reason text default null)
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

-- Support tools for the super admin.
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

-- Creator onboarding.
alter table public.profiles
  add column avatar_path text,
  add column bio text,
  add column instagram text,
  add column tiktok text,
  add column city text,
  add column phone text,
  add column interests text[] not null default '{}',
  add column terms_version integer,
  add column terms_accepted_at timestamptz,
  add column onboarded_at timestamptz,
  add constraint profiles_bio_len check (bio is null or char_length(bio) <= 160),
  add constraint profiles_links_len check (coalesce(char_length(instagram),0) <= 60 and coalesce(char_length(tiktok),0) <= 60
                                          and coalesce(char_length(city),0) <= 60 and coalesce(char_length(phone),0) <= 24),
  add constraint profiles_interests_len check (cardinality(interests) <= 8),
  add constraint profiles_avatar_own check (avatar_path is null or avatar_path like id::text || '/%');

-- Creators can fill these in themselves. Terms and "onboarded" are set only by the functions below.
grant update (bio, instagram, tiktok, city, phone, interests, avatar_path) on public.profiles to authenticated;

-- Terms live in the database so you can edit them later from the admin.
create table public.legal_documents (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('creator','venue')),
  version      integer not null,
  title        text not null,
  body         text not null,
  published_at timestamptz not null default now(),
  unique (kind, version)
);
alter table public.legal_documents enable row level security;
grant select on public.legal_documents to authenticated;
grant insert, update on public.legal_documents to authenticated;
create policy "signed in read terms" on public.legal_documents for select to authenticated using (true);
create policy "super admin writes terms" on public.legal_documents
  for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

insert into public.legal_documents (kind, version, title, body)
values ('creator', 1, 'Creator terms', $terms$OnTheHouse creator terms (first draft, version 1)

1. How it works. You take a gig, get a code, visit the venue within the visit window, and the venue's staff confirm your visit. You then have the filming window to hand in your video.

2. The clock. Your code is valid for 7 days. If it goes unused it expires with no penalty. After your visit is confirmed you have 14 days to submit your video. If you miss that deadline your account is closed. A super admin can reinstate it.

3. Points. An approved video earns 1 point. A rejected video costs 1 point, and you can resubmit while time remains. A rejection that was not your fault costs nothing. At minus 5 points your account is suspended while we review it.

4. Video rights. By taking a gig you agree the venue may repost your approved video on its own Instagram, crediting you. You keep ownership of your video. You give the venue permission to use it for its marketing.

5. Your conduct. Film honestly. Do not use other people's footage, do not misrepresent the venue, and be respectful to staff and other guests. Ask people before filming them in close-up.

6. Gigs and limits. Free accounts can take a limited number of gigs a month. Everyone can hold a limited number of open gigs at once. We may change these limits and will update the numbers shown in the app.

7. Your profile. Your photo, name, handle, links and bio can be seen by venues you work with. Your email and phone number are never shown to venues.

8. Closing and erasing your account. We may suspend or close accounts that break these terms. You can ask us to erase your personal data. Your gig and points history is kept without your name.

9. Changes. We may update these terms. When we do, we will ask you to agree to the new version.

This is a plain-language draft and should be reviewed by a lawyer before launch.$terms$)
on conflict (kind, version) do nothing;

-- Profile photos: private bucket, anyone signed in can view (venues need to see who is coming).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "own avatar insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own avatar update" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own avatar delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "signed in view avatars" on storage.objects
  for select to authenticated using (bucket_id = 'avatars');

create function public.accept_terms(p_kind text default 'creator')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ver integer;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  select max(version) into v_ver from public.legal_documents where kind = p_kind;
  if v_ver is null then raise exception 'No terms published yet'; end if;
  update public.profiles set terms_version = v_ver, terms_accepted_at = now() where id = v_uid;
  perform public.log_event(v_uid, 'terms_accepted', 'profile', v_uid, jsonb_build_object('kind', p_kind, 'version', v_ver));
end;
$$;

-- Marks the creator ready to take gigs, once the basics are in place.
create function public.finish_onboarding()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  p public.profiles;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  select * into p from public.profiles where id = v_uid;
  if p.role <> 'creator' then raise exception 'Only creators have onboarding'; end if;
  if p.terms_version is null then raise exception 'Agree to the terms first'; end if;
  if p.avatar_path is null then raise exception 'Add a profile photo first'; end if;
  if coalesce(trim(p.handle), '') = '' then raise exception 'Add your handle first'; end if;
  if coalesce(trim(p.instagram), '') = '' and coalesce(trim(p.tiktok), '') = '' then
    raise exception 'Add your Instagram or TikTok link first';
  end if;
  update public.profiles set onboarded_at = coalesce(onboarded_at, now()) where id = v_uid;
  perform public.log_event(v_uid, 'onboarding_done', 'profile', v_uid, null);
end;
$$;

-- Super admin removes an unsuitable photo. The creator must add a new one before taking more gigs.
create function public.admin_remove_avatar(p_user uuid, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_path text;
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  select avatar_path into v_path from public.profiles where id = p_user and role = 'creator';
  if not found then raise exception 'Creator not found'; end if;
  update public.profiles set avatar_path = null, onboarded_at = null where id = p_user;
  perform public.log_event((select auth.uid()), 'avatar_removed', 'profile', p_user, jsonb_build_object('reason', p_reason));
  return v_path;
end;
$$;

revoke execute on function public.accept_terms(text), public.finish_onboarding(), public.admin_remove_avatar(uuid, text)
  from public, anon;
grant execute on function public.accept_terms(text), public.finish_onboarding(), public.admin_remove_avatar(uuid, text)
  to authenticated;


-- ============================================================
-- 005 GIGS (applied on top of the above; see supabase/005_gigs.sql)
-- ============================================================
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
-- ============================================================
-- 006: Discover (venues and creators), points moved to the profile header
-- Run in the Supabase SQL editor after 005_gigs.sql.
-- ============================================================

-- Super admin switch: 0 = Creators tab shows "coming soon", 1 = live for paid creators.
insert into public.app_settings (key, int_value) values ('creators_directory_enabled', 0)
on conflict (key) do nothing;

-- A creator chooses whether others can find them. Off by default.
alter table public.profiles add column if not exists discoverable boolean not null default false;
grant update (discoverable) on public.profiles to authenticated;

-- Venues choose whether they are listed, and can say a line about themselves.
alter table public.venues add column if not exists listed boolean not null default true;
alter table public.venues add column if not exists tagline text check (tagline is null or char_length(tagline) <= 140);

-- ---------- Venues directory (any signed-in creator) ----------
create or replace function public.venues_directory()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', v.id, 'name', v.name, 'address', v.address, 'instagram', v.instagram_handle,
      'tagline', v.tagline, 'hours', v.hours,
      'open_gigs', (select count(*) from public.campaigns c where c.venue_id = v.id and c.status = 'live')
    ) as x
    from public.venues v
    where v.status = 'active' and v.listed
      and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'creator' and p.status = 'active')
  ) q;
$$;

-- ---------- Creators directory (paid creators only, and only while the switch is on) ----------
create or replace function public.creators_directory()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_me public.profiles;
begin
  select * into v_me from public.profiles where id = auth.uid();
  if v_me.id is null or v_me.role <> 'creator' or v_me.status <> 'active' then
    raise exception 'Not available';
  end if;
  if coalesce((select int_value from public.app_settings where key = 'creators_directory_enabled'), 0) <> 1 then
    raise exception 'Not open yet';
  end if;
  if v_me.tier <> 'paid' then
    raise exception 'Creators is for paid members';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.full_name, 'handle', p.handle, 'city', p.city, 'bio', p.bio,
      'interests', p.interests, 'instagram', p.instagram, 'tiktok', p.tiktok, 'avatar_path', p.avatar_path,
      'approved', (select count(*) from public.submissions s join public.claims cl on cl.id = s.claim_id
                   where cl.creator_id = p.id and s.status = 'approved')
    ) order by p.full_name)
    from public.profiles p
    where p.role = 'creator' and p.status = 'active' and p.onboarded_at is not null
      and p.discoverable and p.id <> v_me.id
  ), '[]'::jsonb);
end $$;

revoke all on function public.venues_directory() from public, anon;
revoke all on function public.creators_directory() from public, anon;
grant execute on function public.venues_directory() to authenticated;
grant execute on function public.creators_directory() to authenticated;
