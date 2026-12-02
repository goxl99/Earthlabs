-- Complete the referral link: set the dealer's parent distributor (what Dealers list, orders and credit read), remember the original referrer, tell both sides.
create or replace function public.applications_link_referrer() returns trigger
language plpgsql security definer set search_path = public as $$
declare dist public.partners; d public.partners;
begin
  if old.partner_id is null and new.partner_id is not null and new.referred_by is not null then
    select * into d from public.partners where id = new.partner_id;
    select * into dist from public.partners where id = new.referred_by and type_code = 'DST';
    if d.type_code = 'DLR' and dist.id is not null and d.parent_id is null then
      if public.relationship_at(d.id) is null then
        insert into public.partner_relationships(partner_id, parent_id, kind, territory, started_on, reason)
        values (d.id, dist.id, 'primary', d.district, current_date, 'Registered through the distributor''s referral link');
      end if;
      update public.partners set parent_id = dist.id, original_referrer_id = coalesce(original_referrer_id, dist.id) where id = d.id;
      perform public.notify_partner(d.id, 'You are now linked to ' || dist.name, 'From now on place your orders with ' || dist.name || ' (Order from my distributor). Your distributor decides your credit and offers.', '/orders/');
      perform public.notify_partner(dist.id, 'Your referred dealer is approved', d.name || ' (' || d.id || ') registered through your link and is now your dealer.', '/distributor/');
    end if;
    update public.dealer_referrals set status = 'Approved', updated_at = now() where application_id = new.id and status in ('Invited', 'Registered');
  end if;
  return new;
end $$;
revoke execute on function public.applications_link_referrer() from public, anon, authenticated;

-- Backfill dealers linked by referral earlier whose parent was never set
update public.partners p set parent_id = a.referred_by, original_referrer_id = coalesce(p.original_referrer_id, a.referred_by)
from public.applications a join public.partners d on d.id = a.referred_by and d.type_code = 'DST'
where a.partner_id = p.id and p.type_code = 'DLR' and p.parent_id is null and a.referred_by is not null;
