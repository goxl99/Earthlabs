-- EPDMS 036: EarthLabs visibility on distributor-routed orders, ASM territory scoping, batch recall trace, WhatsApp actions, India map summary.
-- Additive. Follows 035. Dealer billing for distributor-routed orders stays hidden from EarthLabs staff.

-- ============ 0) Trigger helper functions must not be callable by clients ============
revoke execute on function public.partner_rel_guard() from public, anon, authenticated;
revoke execute on function public.applications_set_referral() from public, anon, authenticated;
revoke execute on function public.applications_carry_referral() from public, anon, authenticated;
revoke execute on function public.distributor_receive_on_delivery() from public, anon, authenticated;
revoke execute on function public.orders_attribute() from public, anon, authenticated;
revoke execute on function public.no_delete_guard() from public, anon, authenticated;

-- ============ 1) ASM territory scoping ============
-- A Sales user (Area Sales Manager) with assigned districts sees only partners, orders, invoices, claims and applications in those districts.
-- A Sales user with no assigned districts, and every other staff role, keeps full visibility as before.
create table if not exists public.staff_territories (
  user_id uuid not null references public.profiles(id) on delete cascade,
  district text not null check (length(trim(district)) > 0),
  assigned_by uuid default auth.uid(),
  assigned_at timestamptz not null default now(),
  primary key (user_id, district)
);
alter table public.staff_territories enable row level security;
drop policy if exists staff_territories_read on public.staff_territories;
create policy staff_territories_read on public.staff_territories for select using ((select public.is_super()) or user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.staff_territories from anon, authenticated;
grant select on public.staff_territories to authenticated;
drop trigger if exists audit_staff_territories on public.staff_territories;
create trigger audit_staff_territories after insert or delete on public.staff_territories for each row execute function public.audit_row('user_id');

create or replace function public.scope_ok(d text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.my_role() = 'sales' and exists (select 1 from public.staff_territories where user_id = auth.uid())
      then exists (select 1 from public.staff_territories where user_id = auth.uid() and district = d)
    else true end $$;
revoke execute on function public.scope_ok(text) from public, anon;
grant execute on function public.scope_ok(text) to authenticated;

create or replace function public.scope_ok_partner(pid text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.scope_ok((select district from public.partners where id = pid)) $$;
revoke execute on function public.scope_ok_partner(text) from public, anon;
grant execute on function public.scope_ok_partner(text) to authenticated;

create or replace function public.set_asm_territories(uid uuid, districts text[]) returns int
language plpgsql security definer set search_path = public as $$
declare d text; n int := 0;
begin
  if not public.is_super() then raise exception 'Only Super Admin assigns ASM territories'; end if;
  if not exists (select 1 from public.profiles where id = uid and role = 'sales') then raise exception 'Territories can only be assigned to Sales users'; end if;
  delete from public.staff_territories where user_id = uid;
  foreach d in array coalesce(districts, array[]::text[]) loop
    if length(trim(d)) > 0 then insert into public.staff_territories(user_id, district) values (uid, trim(d)) on conflict do nothing; n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public.set_asm_territories(uuid, text[]) from public, anon;
grant execute on function public.set_asm_territories(uuid, text[]) to authenticated;

create or replace function public.asm_assignments() returns table(user_id uuid, full_name text, active boolean, districts text[])
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.active, coalesce((select array_agg(t.district order by t.district) from public.staff_territories t where t.user_id = p.id), array[]::text[])
  from public.profiles p where p.role = 'sales' and public.is_super() order by p.full_name $$;
revoke execute on function public.asm_assignments() from public, anon;
grant execute on function public.asm_assignments() to authenticated;

drop policy if exists partners_read on public.partners;
create policy partners_read on public.partners for select using (((select public.is_staff()) and public.scope_ok(district)) or id = (select public.my_partner()));
drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders for select using (((select public.is_staff()) and public.scope_ok_partner(partner_id)) or partner_id = (select public.my_partner()));
drop policy if exists invoices_read on public.invoices;
create policy invoices_read on public.invoices for select using (
  (select public.my_role()) in ('super_admin', 'accounts') or ((select public.my_role()) = 'sales' and public.scope_ok_partner(partner_id)) or partner_id = (select public.my_partner()));
drop policy if exists claims_read on public.territory_claims;
create policy claims_read on public.territory_claims for select using (((select public.is_staff()) and public.scope_ok(district)) or partner_id = (select public.my_partner()));
drop policy if exists apps_staff_read on public.applications;
create policy apps_staff_read on public.applications for select using ((select public.is_staff()) and public.scope_ok(district));

-- ============ 2) What EarthLabs sees about distributor-routed orders: the order and whether it was received. Never prices or payments. ============
create or replace function public.order_tracking(q text default '') returns table(order_id text, placed_at timestamptz, dealer_id text, dealer text, distributor_id text, distributor text, status text, origin text, units_ordered int, units_dispatched int, challans int, received boolean, received_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, o.created_at, o.dealer_id, pl.name, o.distributor_id, pd.name, o.status, o.order_source,
    (select coalesce(sum(l.units), 0)::int from public.dealer_order_lines l where l.order_id = o.id),
    (select coalesce(sum(l.dispatched_units), 0)::int from public.dealer_order_lines l where l.order_id = o.id),
    (select count(*)::int from public.dealer_dispatches x where x.order_id = o.id),
    o.status in ('Delivered', 'Completed'),
    (select max(x.delivered_at) from public.dealer_dispatches x where x.order_id = o.id)
  from public.dealer_orders o join public.partners pl on pl.id = o.dealer_id join public.partners pd on pd.id = o.distributor_id
  where public.is_staff() and public.scope_ok(pl.district)
    and (coalesce(q, '') = '' or o.id ilike '%' || q || '%' or pl.name ilike '%' || q || '%' or pd.name ilike '%' || q || '%' or o.dealer_id ilike '%' || q || '%' or o.distributor_id ilike '%' || q || '%')
  order by o.created_at desc limit 1000 $$;
revoke execute on function public.order_tracking(text) from public, anon;
grant execute on function public.order_tracking(text) to authenticated;

create or replace function public.order_tracking_lines(oid text) returns table(sku text, product text, units int, dispatched int, pending int)
language sql stable security definer set search_path = public as $$
  select l.sku, k.name, l.units, l.dispatched_units, l.units - l.dispatched_units
  from public.dealer_order_lines l join public.dealer_orders o on o.id = l.order_id join public.partners pl on pl.id = o.dealer_id left join public.skus k on k.sku = l.sku
  where l.order_id = oid and public.is_staff() and public.scope_ok(pl.district) order by l.sku $$;
revoke execute on function public.order_tracking_lines(text) from public, anon;
grant execute on function public.order_tracking_lines(text) to authenticated;

create or replace function public.material_trace(q text default '') returns table(dispatched_at timestamptz, challan text, distributor_id text, distributor text, dealer_id text, dealer text, sku text, product text, batch_ref text, units int, delivered boolean)
language sql stable security definer set search_path = public as $$
  select d.dispatched_at, d.id, d.distributor_id, pd.name, d.dealer_id, pl.name, l.sku, k.name, l.batch_ref, l.units, d.delivered_at is not null
  from public.dealer_dispatches d
  join public.dealer_dispatch_lines l on l.dispatch_id = d.id
  join public.partners pd on pd.id = d.distributor_id join public.partners pl on pl.id = d.dealer_id left join public.skus k on k.sku = l.sku
  where public.is_staff() and public.scope_ok(pl.district) and (coalesce(q, '') = '' or l.batch_ref ilike '%' || q || '%' or d.dealer_id ilike '%' || q || '%' or d.distributor_id ilike '%' || q || '%' or l.sku ilike '%' || q || '%' or pl.name ilike '%' || q || '%')
  order by d.dispatched_at desc limit 1000 $$;
revoke execute on function public.material_trace(text) from public, anon;
grant execute on function public.material_trace(text) to authenticated;

-- ============ 3) Batch recall trace: EarthLabs -> partner, distributor -> dealer, and what is still on a distributor's shelf ============
create or replace function public.batch_recall(b text) returns table(level text, ref text, at timestamptz, from_id text, from_name text, to_id text, to_name text, sku text, product text, units int, delivered boolean)
language plpgsql stable security definer set search_path = public as $$
declare k text := trim(coalesce(b, ''));
begin
  if not public.is_staff() then raise exception 'Only EarthLabs staff can trace a batch'; end if;
  if length(k) < 3 then raise exception 'Enter at least 3 characters of the batch number'; end if;
  return query
    select 'EarthLabs to partner'::text, dn.order_id, dn.dispatched_at, 'EARTHLABS'::text, 'EarthLabs'::text, o.partner_id, pt.name, ol.sku, s.name, ol.units, o.status = 'Delivered'
    from public.dispatch_notes dn join public.orders o on o.id = dn.order_id join public.order_lines ol on ol.order_id = o.id join public.partners pt on pt.id = o.partner_id left join public.skus s on s.sku = ol.sku
    where dn.batch_ref ilike '%' || k || '%' and public.scope_ok(pt.district)
    union all
    select 'Distributor to dealer', d.id, d.dispatched_at, d.distributor_id, pd.name, d.dealer_id, pl.name, l.sku, s.name, l.units, d.delivered_at is not null
    from public.dealer_dispatches d join public.dealer_dispatch_lines l on l.dispatch_id = d.id join public.partners pd on pd.id = d.distributor_id join public.partners pl on pl.id = d.dealer_id left join public.skus s on s.sku = l.sku
    where l.batch_ref ilike '%' || k || '%' and public.scope_ok(pl.district)
    union all
    select 'Still with distributor', 'STOCK', null::timestamptz, st.distributor_id, pd.name, st.distributor_id, pd.name, st.sku, s.name, st.on_hand, true
    from public.distributor_stock st join public.partners pd on pd.id = st.distributor_id left join public.skus s on s.sku = st.sku
    where st.batch_ref ilike '%' || k || '%' and st.on_hand > 0 and public.scope_ok(pd.district)
    order by 3 desc nulls last;
end $$;
revoke execute on function public.batch_recall(text) from public, anon;
grant execute on function public.batch_recall(text) to authenticated;

-- Notify every partner touched by a batch (Super Admin). Uses the normal notification rules (in-app, e-mail, WhatsApp if switched on).
create or replace function public.batch_recall_notify(b text, msg text) returns int
language plpgsql security definer set search_path = public as $$
declare k text := trim(coalesce(b, '')); r record; n int := 0;
begin
  if not public.is_super() then raise exception 'Only Super Admin sends a recall notice'; end if;
  if length(k) < 3 then raise exception 'Enter at least 3 characters of the batch number'; end if;
  if coalesce(trim(msg), '') = '' then raise exception 'Write the notice'; end if;
  for r in
    select distinct pid from (
      select o.partner_id pid from public.dispatch_notes dn join public.orders o on o.id = dn.order_id where dn.batch_ref ilike '%' || k || '%'
      union select d.distributor_id from public.dealer_dispatches d join public.dealer_dispatch_lines l on l.dispatch_id = d.id where l.batch_ref ilike '%' || k || '%'
      union select d.dealer_id from public.dealer_dispatches d join public.dealer_dispatch_lines l on l.dispatch_id = d.id where l.batch_ref ilike '%' || k || '%'
      union select st.distributor_id from public.distributor_stock st where st.batch_ref ilike '%' || k || '%' and st.on_hand > 0
    ) x
  loop
    perform public.notify_partner(r.pid, 'Batch notice: ' || k, trim(msg), '/notifications/'); n := n + 1;
  end loop;
  insert into public.audit_log(actor, actor_role, action, table_name, row_key, new_row)
  values (auth.uid(), public.my_role(), 'RECALL_NOTICE', 'batch', k, jsonb_build_object('batch', k, 'partners', n, 'message', trim(msg)));
  return n;
end $$;
revoke execute on function public.batch_recall_notify(text, text) from public, anon;
grant execute on function public.batch_recall_notify(text, text) to authenticated;

-- ============ 4) WhatsApp actions ============
-- audience: {"types": ["DLR"], "districts": ["Vadodara"], "distributor": "ELP-DST-0001"}. EarthLabs staff see their scope; a distributor only its own dealers.
create or replace function public.whatsapp_audience(aud jsonb default '{}') returns table(partner_id text, name text, type_code text, district text, phone text, distributor_id text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.type_code, p.district, p.phone, public.relationship_at(p.id)
  from public.partners p
  where p.status = 'Active' and coalesce(p.phone, '') <> ''
    and (
      (public.is_staff() and public.scope_ok(p.district))
      or (public.my_role() = 'distributor' and public.relationship_at(p.id) = public.my_partner())
    )
    and (not (aud ? 'types') or jsonb_array_length(aud -> 'types') = 0 or p.type_code in (select jsonb_array_elements_text(aud -> 'types')))
    and (not (aud ? 'districts') or jsonb_array_length(aud -> 'districts') = 0 or p.district in (select jsonb_array_elements_text(aud -> 'districts')))
    and (coalesce(aud ->> 'distributor', '') = '' or public.relationship_at(p.id) = aud ->> 'distributor')
  order by p.name limit 500 $$;
revoke execute on function public.whatsapp_audience(jsonb) from public, anon;
grant execute on function public.whatsapp_audience(jsonb) to authenticated;

create or replace function public.whatsapp_broadcast(aud jsonb, body_ text) returns int
language plpgsql security definer set search_path = public as $$
declare wa jsonb; r record; ph text; n int := 0; m text := trim(coalesce(body_, ''));
begin
  if not (public.is_staff() or public.my_role() = 'distributor') then raise exception 'Not allowed'; end if;
  if public.my_role() in ('accounts', 'warehouse') then raise exception 'Only Sales and Super Admin send WhatsApp campaigns'; end if;
  if m = '' or length(m) > 900 then raise exception 'The message must be between 1 and 900 characters'; end if;
  select value into wa from public.settings where key = 'whatsapp';
  if not coalesce((wa ->> 'enabled')::boolean, false) then raise exception 'WhatsApp sending is not switched on. Open the chats yourself from the list, or ask Super Admin to switch it on'; end if;
  for r in select * from public.whatsapp_audience(aud) loop
    ph := regexp_replace(coalesce(r.phone, ''), '[^0-9]', '', 'g');
    if length(ph) = 10 then ph := '91' || ph; end if;
    if ph ~ '^[0-9]{11,15}$' then insert into public.whatsapp_outbox(to_phone, body) values (ph, m); n := n + 1; end if;
  end loop;
  insert into public.audit_log(actor, actor_role, action, table_name, row_key, new_row)
  values (auth.uid(), public.my_role(), 'WHATSAPP_BROADCAST', 'whatsapp_outbox', coalesce(public.my_partner(), 'EARTHLABS'), jsonb_build_object('audience', aud, 'recipients', n, 'message', m));
  return n;
end $$;
revoke execute on function public.whatsapp_broadcast(jsonb, text) from public, anon;
grant execute on function public.whatsapp_broadcast(jsonb, text) to authenticated;

-- ============ 5) India map layers: one row per state, honouring the caller's scope (security invoker, so row security applies) ============
create or replace function public.state_summary() returns table(state text, partners int, active int, distributors int, dealers int, open_applications int, orders_90d int, sales_90d numeric)
language sql stable security invoker set search_path = public as $$
  with s as (select distinct state from public.partners union select distinct state from public.applications)
  select s.state,
    (select count(*)::int from public.partners p where p.state = s.state),
    (select count(*)::int from public.partners p where p.state = s.state and p.status = 'Active'),
    (select count(*)::int from public.partners p where p.state = s.state and p.type_code = 'DST' and p.status = 'Active'),
    (select count(*)::int from public.partners p where p.state = s.state and p.type_code = 'DLR' and p.status = 'Active'),
    (select count(*)::int from public.applications a where a.state = s.state and a.status not in ('Approved', 'Rejected', 'Active')),
    (select count(*)::int from public.orders o join public.partners p on p.id = o.partner_id where p.state = s.state and o.created_at > now() - interval '90 days' and o.status <> 'Cancelled'),
    (select coalesce(sum(o.total), 0) from public.orders o join public.partners p on p.id = o.partner_id where p.state = s.state and o.created_at > now() - interval '90 days' and o.status <> 'Cancelled')
  from s where s.state is not null order by s.state $$;
revoke execute on function public.state_summary() from public, anon;
grant execute on function public.state_summary() to authenticated;
