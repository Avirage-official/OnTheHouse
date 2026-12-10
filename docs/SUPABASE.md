# Supabase setup

Everything the database needs for OnTheHouse: tables, security rules, the game rules as functions, and the video bucket.
The runnable files are `supabase/schema.sql` and `supabase/cron.sql`. The same SQL is printed at the bottom of this page.

## Set up, in order

1. **Create the project** at supabase.com. Pick the Singapore region, since your creators and venues are there.
2. **Run the schema.** SQL Editor, New query, paste `supabase/schema.sql`, Run. It should finish with no errors.
3. **Run the cleanup job.** New query, paste `supabase/cron.sql`, Run. If it errors, turn on pg_cron under Database, Extensions, then run it again.
4. **Auth settings** (Authentication in the dashboard):
   - Email sign-in on. Decide whether new creators must confirm their email (recommended).
   - Set Site URL to your Vercel address, and add it under Redirect URLs.
   - Turn on authenticator-app (TOTP) multi-factor sign-in. Admin and reviewer powers need it (see below).
5. **Add the keys to Vercel** (Project, Settings, Environment Variables). Never put them in the repo:

   | Name | Where to find it | Safe in the browser? |
   | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project Settings, API | yes |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings, API (the anon or publishable key) | yes |
   | `SUPABASE_SERVICE_ROLE_KEY` | Project Settings, API (the service role or secret key) | **no. Server only, never prefix with NEXT_PUBLIC** |

6. **Create the super admin.**
   - Authentication, Users, Add user: your email and a strong password, tick auto-confirm.
   - Then run this in the SQL Editor with your email:

   ```sql
   update public.profiles set role = 'super_admin'
   where id = (select id from auth.users where email = 'you@example.com');
   ```

   Nobody can make themselves an admin by signing up. Every sign-up is a creator, and this is the only way to get the role.
7. **Admin and 2FA.** Super admin and reviewer actions only work after signing in with the second step (authenticator app). That is enforced inside the database by the `has_mfa()` function, not just in the screens. The 2FA enrolment screen is part of the admin build. To test earlier, temporarily change `'aal2'` to `'aal1'` in `has_mfa()`, then change it back.

## Staff accounts (waiters and venue managers)

For now, create them by hand: add the user in Authentication, then:

```sql
update public.profiles set role = 'waiter' where id = '<user id>';
insert into public.venue_staff (user_id, venue_id, staff_role) values ('<user id>', '<venue id>', 'waiter');
```

Use `'venue_manager'` and `'manager'` for owners who should see and download approved videos. A screen for this comes later.

## How the rules are enforced

The app calls these with `supabase.rpc('name', {...})`. The checks live in the database, so a modified browser cannot skip them.

| Function | Who | What it does |
| --- | --- | --- |
| `claim_gig(campaign, rights_accepted)` | creator | Accepts a gig. Needs the usage-rights tick. Issues a 6-character code valid for the gig's visit window (7 days). Locks the gig so the last slot cannot be double-booked. |
| `lookup_code(code)` | waiter | Shows who the code belongs to and whether it is valid. Changes nothing. |
| `check_in(code)` | waiter | Starts the shoot and the clock (14 days). Works once, only at the right venue. |
| `submit_video(claim, path)` | creator | Hands in a video after it is uploaded to storage. Only before the deadline. Counts the attempt. |
| `review_submission(...)` | reviewer, admin | Approve (+1) or reject (-1, or 0 when "not their fault"). A rejection needs a note. |
| `admin_set_account_status(...)` | super admin | Reinstate, suspend or close an account. Can reset the score to 0. |
| `expire_overdue()` | scheduled, every 15 min | Expires unused codes (no penalty, slot reopens). Closes accounts that checked in but missed the deadline. |

Points: approved +1, rejected -1, rejected then approved on resubmit nets 0. At -5 the account is **suspended** until you confirm closing it. Every change is recorded in `point_events` and `audit_log`.

## Decisions I made that you can change

- **Missed deadline closes the account automatically** (as you said). It is not deleted, and a super admin can reinstate it from the audit trail.
- **Slow review never costs the creator.** After a rejection they always get at least 3 days to resubmit, even if the original deadline is nearly up. Change `interval '3 days'` in `review_submission`.
- **Unlimited resubmits** inside the deadline. Add a cap if you want one.
- **No limit on gigs a creator can hold at once.** Ghosting costs an account, but a limit of 2 or 3 would stop someone hoarding slots.
- **Videos are capped at 50 MB** so the bucket works on any plan. Raise `file_size_limit` if your plan allows more.
- **Codes are 6 characters.** The app should rate-limit `lookup_code` and `check_in` attempts per waiter.
- **Venue managers get approved videos through a server route** that creates a short-lived download link, so there is no storage policy for them.

## Tested

I ran this schema against a real Postgres 16 with a stand-in for Supabase's auth and storage, and checked: signup cannot grant a role, creators cannot edit their own score or role, the last slot cannot be double-booked, the wrong venue's waiter is refused, a code works once, reject-then-approve nets 0, -5 suspends, a zero-point rejection does not re-suspend, 2FA is required for review, unused codes expire without penalty, missed deadlines close the account, and logged-out visitors can read and call nothing. It has not yet run on a real Supabase project, so the first run there is the final check.

## The SQL

### schema.sql

```sql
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
                   check (status in ('active','paused','closed')),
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
                       check (status in ('draft','live','paused','closed')),
  created_by           uuid references public.profiles (id),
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

-- Table privileges: the logged-out role gets nothing at all.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- Logged-in users: read only, except a few tables admins manage through policies.
revoke insert, update, delete on all tables in schema public from authenticated;
grant insert, update, delete on public.venues, public.venue_staff, public.campaigns to authenticated;
-- People can edit only their own name and handle. Never role, status or points.
grant update (full_name, handle) on public.profiles to authenticated;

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
begin
  if v_uid is null then raise exception 'Sign in first'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if v_prof.role is distinct from 'creator' or v_prof.status <> 'active' then
    raise exception 'This account cannot take gigs';
  end if;
  if not coalesce(p_rights_accepted, false) then
    raise exception 'Tick the box to agree the venue can repost your video';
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
```

### cron.sql

```sql
-- OnTheHouse scheduled cleanup. Run this AFTER schema.sql, as its own query.
-- Every 15 minutes it expires unused codes and closes accounts that missed the deadline.
-- If it errors, turn on pg_cron first: Database -> Extensions -> pg_cron, then run it again.

create extension if not exists pg_cron;
select cron.schedule('onthehouse-expire-overdue', '*/15 * * * *', $$select public.expire_overdue()$$);
```
