-- A dealer who registered through a distributor's referral link is linked to that distributor as soon as EarthLabs approves the application.
create or replace function public.applications_link_referrer() returns trigger
language plpgsql security definer set search_path = public as $$
declare dist public.partners; d public.partners;
begin
  if old.partner_id is null and new.partner_id is not null and new.referred_by is not null then
    select * into d from public.partners where id = new.partner_id;
    select * into dist from public.partners where id = new.referred_by and type_code = 'DST';
    if d.type_code = 'DLR' and dist.id is not null and public.relationship_at(d.id) is null then
      insert into public.partner_relationships(partner_id, parent_id, kind, territory, started_on, reason)
      values (d.id, dist.id, 'primary', d.district, current_date, 'referral');
    end if;
    update public.dealer_referrals set status = 'Approved', updated_at = now() where application_id = new.id and status in ('Invited', 'Registered');
  end if;
  return new;
end $$;
revoke execute on function public.applications_link_referrer() from public, anon, authenticated;
drop trigger if exists applications_link_referrer_t on public.applications;
create trigger applications_link_referrer_t after update of partner_id on public.applications for each row execute function public.applications_link_referrer();

-- Backfill: already-approved referral dealers that were never linked
insert into public.partner_relationships(partner_id, parent_id, kind, territory, started_on, reason)
select p.id, a.referred_by, 'primary', p.district, current_date, 'referral'
from public.applications a join public.partners p on p.id = a.partner_id join public.partners d on d.id = a.referred_by and d.type_code = 'DST'
where p.type_code = 'DLR' and a.referred_by is not null and public.relationship_at(p.id) is null;
update public.dealer_referrals r set status = 'Approved', updated_at = now()
where r.application_id in (select id from public.applications where partner_id is not null) and r.status in ('Invited', 'Registered');
