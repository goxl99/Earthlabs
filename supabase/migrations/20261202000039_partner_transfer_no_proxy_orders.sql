-- EPDMS 039: ordering rules made strict, and partner transfer made explicit.
-- 1) A distributor orders for himself only. He can no longer create an order on behalf of a dealer.
--    A linked dealer orders from his distributor (place_dealer_order); that order is seen by the dealer and the distributor, never by EarthLabs.
-- 2) Partner transfer: EarthLabs can link a direct dealer to a distributor (or move / unlink one). Both sides are told, and the dealer's orders go the new way.
drop function if exists public.place_dealer_order_for(text, jsonb);

-- How many orders the partner still has open with EarthLabs (not delivered or cancelled). They stay with EarthLabs when the partner is transferred.
create or replace function public.partner_open_company_orders(pid text) returns int
language sql stable security definer set search_path = public as $$
  select case when coalesce(public.my_role() in ('super_admin', 'sales'), false)
    then (select count(*)::int from public.orders where partner_id = pid and status not in ('Delivered', 'Cancelled')) end $$;
revoke all on function public.partner_open_company_orders(text) from public, anon;
grant execute on function public.partner_open_company_orders(text) to authenticated;

create or replace function public.set_partner_parent(pid text, parent text, why text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c public.partners; p public.partners; cl int; pl int;
begin
  if public.my_role() not in ('super_admin', 'sales') then raise exception 'Only EarthLabs (Super Admin or Sales) can link or reassign a partner'; end if;
  select * into c from public.partners where id = pid; if c.id is null then raise exception 'Partner not found'; end if;
  if parent is not null then
    select * into p from public.partners where id = parent; if p.id is null then raise exception 'Parent partner not found'; end if;
    if p.id = c.id then raise exception 'A partner cannot be its own parent'; end if;
    select level into cl from public.partner_types where code = c.type_code;
    select level into pl from public.partner_types where code = p.type_code;
    if pl <= cl then raise exception 'The parent must be a higher level than the partner'; end if;
    if p.status <> 'Active' then raise exception 'The new distributor is not active'; end if;
  end if;
  if c.parent_id is not distinct from parent then return; end if;
  update public.partner_relationships set ended_on = current_date, reason = coalesce(reason, why)
    where partner_id = pid and kind = 'primary' and ended_on is null;
  if parent is not null then
    insert into public.partner_relationships (partner_id, parent_id, kind, territory, reason)
    values (pid, parent, 'primary', c.district, coalesce(why, case when c.parent_id is null then 'Initial assignment' else 'Reassignment' end));
  end if;
  update public.partners set parent_id = parent where id = pid;
  if c.original_referrer_id is null and parent is not null then update public.partners set original_referrer_id = parent where id = pid; end if;
  -- Tell both sides, so nobody keeps ordering the old way.
  if parent is not null then
    perform public.notify_partner(pid, 'You are now linked to ' || p.name, 'From now on place your orders with ' || p.name || ' (Order from my distributor). Orders you already placed with EarthLabs carry on as they are.', '/orders/');
    perform public.notify_partner(parent, 'A dealer has been linked to you', c.name || ' (' || pid || ') is now your dealer. Their orders will reach you in Distributor business. Fulfil them from your stock, or buy from EarthLabs for yourself.', '/distributor/');
  else
    perform public.notify_partner(pid, 'You now order directly from EarthLabs', 'Your link to your distributor has ended. Place your orders with EarthLabs.', '/orders/');
  end if;
  if c.parent_id is not null and c.parent_id is distinct from parent then
    perform public.notify_partner(c.parent_id, 'A dealer has been moved away', c.name || ' (' || pid || ') is no longer linked to you.', '/distributor/');
  end if;
end $$;
revoke execute on function public.set_partner_parent(text, text, text) from public, anon;
grant execute on function public.set_partner_parent(text, text, text) to authenticated;

-- A link ends on the day it is closed: after an unlink or transfer the dealer is immediately direct (or with the new distributor), not "still linked until tomorrow".
create or replace function public.relationship_at(pid text, on_date date default current_date) returns text
language sql stable security definer set search_path = public as $$
  select parent_id from public.partner_relationships
  where partner_id = pid and kind = 'primary' and started_on <= on_date and (ended_on is null or ended_on > on_date)
  order by started_on desc, id desc limit 1 $$;
revoke execute on function public.relationship_at(text, date) from public, anon;
grant execute on function public.relationship_at(text, date) to authenticated;
