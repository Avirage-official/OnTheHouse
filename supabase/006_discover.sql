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
