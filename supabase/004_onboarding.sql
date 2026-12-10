-- Run once in the Supabase SQL editor (already included in schema.sql for new projects).
-- Creator onboarding: profile fields, photo storage, terms, and a gate on taking gigs.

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

-- Taking a gig now needs a finished profile.
create or replace function public.claim_gig(p_campaign uuid, p_rights_accepted boolean)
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
