-- Dealer referral links that can be revisited, re-issued, and that pre-fill the registration form.
alter table public.dealer_referrals add column if not exists token text;
update public.dealer_referrals set token = substr(replace(gen_random_uuid()::text, '-', ''), 1, 14) where token is null;
alter table public.dealer_referrals alter column token set default substr(replace(gen_random_uuid()::text, '-', ''), 1, 14);
alter table public.dealer_referrals alter column token set not null;
create unique index if not exists dealer_referrals_token_u on public.dealer_referrals (token);
alter table public.dealer_referrals add column if not exists updated_at timestamptz not null default now();

-- Issue (or re-open) a referral. The same distributor asking again for the same mobile number or GSTIN gets the same link back.
create or replace function public.refer_dealer(biz text, contact text, ph text, mail text, st text, dist text, gst text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); d text := right(regexp_replace(coalesce(ph, ''), '\D', '', 'g'), 10); r public.dealer_referrals;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor can refer a dealer'; end if;
  if coalesce(trim(biz), '') = '' or length(d) < 10 then raise exception 'Business name and a 10-digit mobile number are required'; end if;
  if exists (select 1 from public.partners where right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = d or (coalesce(gst, '') <> '' and upper(gstin) = upper(gst))) then
    raise exception 'This dealer is already a registered EarthLabs partner';
  end if;
  if exists (select 1 from public.applications where status not in ('Rejected') and (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = d or (coalesce(gst, '') <> '' and upper(gstin) = upper(gst)))) then
    raise exception 'An application for this dealer already exists';
  end if;
  select * into r from public.dealer_referrals
   where status = 'Invited' and (right(regexp_replace(phone, '\D', '', 'g'), 10) = d or (coalesce(gst, '') <> '' and upper(gstin) = upper(gst))) limit 1;
  if r.id is not null then
    if r.distributor_id <> me then raise exception 'This dealer has already been referred by another distributor'; end if;
    update public.dealer_referrals set business_name = trim(biz), contact_name = coalesce(nullif(trim(contact), ''), contact_name), email = coalesce(nullif(trim(mail), ''), email),
      state = coalesce(nullif(st, ''), state), district = coalesce(nullif(dist, ''), district), updated_at = now() where id = r.id returning * into r;
  else
    insert into public.dealer_referrals (distributor_id, business_name, contact_name, phone, email, state, district, gstin)
    values (me, trim(biz), nullif(trim(contact), ''), ph, nullif(trim(mail), ''), nullif(st, ''), nullif(dist, ''), nullif(upper(trim(gst)), '')) returning * into r;
  end if;
  return jsonb_build_object('referral_id', r.id, 'referral_code', me, 'token', r.token, 'link', '/partner/register/?type=DLR&ref=' || me || '&inv=' || r.token);
end $$;
revoke execute on function public.refer_dealer(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.refer_dealer(text, text, text, text, text, text, text) to authenticated;

-- A fresh link for an existing referral (the old link stops working), or withdraw it.
create or replace function public.reissue_referral(rid bigint, withdraw boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); r public.dealer_referrals;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor can manage referrals'; end if;
  select * into r from public.dealer_referrals where id = rid and distributor_id = me;
  if r.id is null then raise exception 'Referral not found'; end if;
  if r.status not in ('Invited', 'Expired') then raise exception 'This dealer has already registered'; end if;
  if withdraw then
    update public.dealer_referrals set status = 'Expired', updated_at = now() where id = rid;
    return jsonb_build_object('referral_id', rid, 'status', 'Expired');
  end if;
  if exists (select 1 from public.dealer_referrals o where o.id <> rid and o.status = 'Invited' and right(regexp_replace(o.phone, '\D', '', 'g'), 10) = right(regexp_replace(r.phone, '\D', '', 'g'), 10)) then
    raise exception 'This dealer already has an active referral';
  end if;
  update public.dealer_referrals set status = 'Invited', token = substr(replace(gen_random_uuid()::text, '-', ''), 1, 14), updated_at = now() where id = rid returning * into r;
  return jsonb_build_object('referral_id', r.id, 'token', r.token, 'link', '/partner/register/?type=DLR&ref=' || me || '&inv=' || r.token);
end $$;
revoke execute on function public.reissue_referral(bigint, boolean) from public, anon;
grant execute on function public.reissue_referral(bigint, boolean) to authenticated;

-- The registration page asks what the distributor already told us, using the private token in the link. Returns only basic details.
create or replace function public.referral_invite(tok text) returns table (business_name text, contact_name text, phone text, email text, state text, district text, gstin text, distributor_id text, distributor_name text)
language sql stable security definer set search_path = public as $$
  select r.business_name, r.contact_name, r.phone, r.email, r.state, r.district, r.gstin, r.distributor_id, p.name
  from public.dealer_referrals r join public.partners p on p.id = r.distributor_id
  where length(coalesce(tok, '')) >= 10 and r.token = tok and r.status = 'Invited';
$$;
grant execute on function public.referral_invite(text) to anon, authenticated;

-- Applications made through a link: attribute to that distributor and close the invitation.
create or replace function public.applications_set_referral() returns trigger language plpgsql security definer set search_path = public as $$
declare code text := upper(trim(coalesce(new.answers ->> 'referral', ''))); tok text := trim(coalesce(new.answers ->> 'invite', '')); d public.partners; r public.dealer_referrals;
begin
  if tok <> '' then
    select * into r from public.dealer_referrals where token = tok and status = 'Invited';
    if r.id is not null then code := r.distributor_id; end if;
  end if;
  if code <> '' then
    select * into d from public.partners where id = code and type_code = 'DST';
    if d.id is not null and d.status = 'Active' then new.referred_by := d.id; new.registration_source := 'distributor_referral'; end if;
  end if;
  return new;
end $$;

create or replace function public.applications_close_referral() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.answers ->> 'invite', '') <> '' then
    update public.dealer_referrals set status = 'Registered', application_id = new.id, updated_at = now() where token = new.answers ->> 'invite' and status = 'Invited';
  end if;
  return new;
end $$;
drop trigger if exists applications_close_referral_t on public.applications;
create trigger applications_close_referral_t after insert on public.applications for each row execute function public.applications_close_referral();
revoke execute on function public.applications_close_referral() from public, anon, authenticated;
