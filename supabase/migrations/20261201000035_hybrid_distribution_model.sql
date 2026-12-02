-- EPDMS 035: hybrid distribution model (EarthLabs central layer + distributor operational layer).
-- Additive and idempotent. Nothing here removes or rewrites existing rows; existing partners, orders and ledgers are back-filled.
-- Rules honoured: EarthLabs approves every partner; distributors never approve, re-ID, delete or transfer partners;
-- relationships are effective-dated and never overwritten; EarthLabs<->distributor and distributor<->dealer ledgers stay separate.

-- ============ 1) Effective-dated partner relationships ============
create table if not exists public.partner_relationships (
  id bigint generated always as identity primary key,
  partner_id text not null references public.partners(id),
  parent_id text not null references public.partners(id),
  kind text not null default 'primary' check (kind in ('primary', 'additional', 'temporary')),
  territory text,
  started_on date not null default current_date,
  ended_on date,
  reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (partner_id <> parent_id),
  check (ended_on is null or ended_on >= started_on)
);
create unique index if not exists partner_rel_one_open_primary on public.partner_relationships (partner_id) where kind = 'primary' and ended_on is null;
create index if not exists partner_rel_parent_idx on public.partner_relationships (parent_id, ended_on);
create index if not exists partner_rel_partner_idx on public.partner_relationships (partner_id, started_on desc);

-- back-fill from the existing single parent_id (history starts at the partner's registration date)
insert into public.partner_relationships (partner_id, parent_id, kind, territory, started_on, reason)
select p.id, p.parent_id, 'primary', p.district, p.created_at::date, 'Back-filled from existing assignment'
from public.partners p
where p.parent_id is not null
  and not exists (select 1 from public.partner_relationships r where r.partner_id = p.id and r.kind = 'primary' and r.ended_on is null);

alter table public.partners add column if not exists original_referrer_id text references public.partners(id);
alter table public.partners add column if not exists registration_source text not null default 'direct' check (registration_source in ('direct', 'distributor_referral'));
-- the first distributor a partner was ever linked to, for partners that already had one
update public.partners p set original_referrer_id = r.parent_id
from (select distinct on (partner_id) partner_id, parent_id from public.partner_relationships order by partner_id, started_on, id) r
where r.partner_id = p.id and p.original_referrer_id is null;

alter table public.partner_relationships enable row level security;
drop policy if exists partner_rel_read on public.partner_relationships;
create policy partner_rel_read on public.partner_relationships for select
  using ((select public.is_staff()) or partner_id = (select public.my_partner()) or parent_id = (select public.my_partner()));
revoke insert, update, delete, truncate on public.partner_relationships from anon, authenticated;
grant select on public.partner_relationships to authenticated;

-- history can never be deleted or rewritten except by closing an open row (ended_on / reason)
create or replace function public.partner_rel_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Partner relationship history cannot be deleted'; end if;
  if (new.partner_id, new.parent_id, new.kind, new.started_on) is distinct from (old.partner_id, old.parent_id, old.kind, old.started_on) then
    raise exception 'Partner relationship history cannot be rewritten; close it and open a new one';
  end if;
  return new;
end $$;
drop trigger if exists partner_rel_guard_t on public.partner_relationships;
create trigger partner_rel_guard_t before update or delete on public.partner_relationships for each row execute function public.partner_rel_guard();
drop trigger if exists audit_partner_rel on public.partner_relationships;
create trigger audit_partner_rel after insert or update on public.partner_relationships for each row execute function public.audit_row('id');

-- who was responsible for a partner on a given date
create or replace function public.relationship_at(pid text, on_date date default current_date) returns text
language sql stable security definer set search_path = public as $$
  select parent_id from public.partner_relationships
  where partner_id = pid and kind = 'primary' and started_on <= on_date and (ended_on is null or ended_on >= on_date)
  order by started_on desc, id desc limit 1 $$;
revoke execute on function public.relationship_at(text, date) from public, anon;
grant execute on function public.relationship_at(text, date) to authenticated;

-- Link / re-link one partner. Super Admin or Sales only; the old link is closed, never overwritten.
drop function if exists public.set_partner_parent(text, text);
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
end $$;
revoke execute on function public.set_partner_parent(text, text, text) from public, anon;
grant execute on function public.set_partner_parent(text, text, text) to authenticated;

-- Distributor replacement: move every partner of one distributor to another in one step (Super Admin only).
create or replace function public.reassign_all_partners(from_parent text, to_parent text, why text) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.is_super() then raise exception 'Only Super Admin can reassign a whole distributor network'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'A reason is required'; end if;
  if from_parent = to_parent then raise exception 'Choose two different distributors'; end if;
  for r in select id from public.partners where parent_id = from_parent loop
    perform public.set_partner_parent(r.id, to_parent, why); n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.reassign_all_partners(text, text, text) from public, anon;
grant execute on function public.reassign_all_partners(text, text, text) to authenticated;

-- A distributor may only ask. Super Admin decides through the existing change_requests approvals screen.
create or replace function public.request_partner_change(kind_ text, pid text, note text) returns bigint
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); c public.partners; rid bigint;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor can raise this request'; end if;
  if kind_ not in ('dealer_reassign', 'territory_change', 'credit_exception', 'special_commercial') then raise exception 'Unknown request type'; end if;
  select * into c from public.partners where id = pid and parent_id = me;
  if c.id is null then raise exception 'That partner is not in your network'; end if;
  insert into public.change_requests (kind, payload, summary)
  values (kind_, jsonb_build_object('partner_id', pid, 'from_distributor', me, 'note', note), kind_ || ' for ' || c.name || ' (' || pid || ') by ' || me)
  returning id into rid;
  return rid;
end $$;
revoke execute on function public.request_partner_change(text, text, text) from public, anon;
grant execute on function public.request_partner_change(text, text, text) to authenticated;

-- ============ 2) Referral onboarding: distributor refers, EarthLabs verifies and approves ============
alter table public.applications add column if not exists referred_by text references public.partners(id);
alter table public.applications add column if not exists registration_source text not null default 'direct' check (registration_source in ('direct', 'distributor_referral'));

-- The public form passes the distributor's Partner ID inside the answers (key "referral"); no change to submit_application.
create or replace function public.applications_set_referral() returns trigger language plpgsql security definer set search_path = public as $$
declare code text := upper(trim(coalesce(new.answers ->> 'referral', ''))); d public.partners;
begin
  if code <> '' then
    select * into d from public.partners where id = code and type_code = 'DST';
    if d.id is not null and d.status = 'Active' then new.referred_by := d.id; new.registration_source := 'distributor_referral'; end if;
  end if;
  return new;
end $$;
drop trigger if exists applications_set_referral_t on public.applications;
create trigger applications_set_referral_t before insert on public.applications for each row execute function public.applications_set_referral();

-- when EarthLabs approves and a Partner ID exists, carry the referral source onto the partner (never changes later)
create or replace function public.applications_carry_referral() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.partner_id is not null and (old.partner_id is distinct from new.partner_id) then
    update public.partners set original_referrer_id = coalesce(original_referrer_id, new.referred_by), registration_source = new.registration_source
    where id = new.partner_id;
  end if;
  return new;
end $$;
drop trigger if exists applications_carry_referral_t on public.applications;
create trigger applications_carry_referral_t after update of partner_id on public.applications for each row execute function public.applications_carry_referral();

-- Distributor's "Add New Dealer": a tracked invitation. Duplicates are caught by mobile number and GSTIN across partners, applications and invitations.
create table if not exists public.dealer_referrals (
  id bigint generated always as identity primary key,
  distributor_id text not null references public.partners(id),
  business_name text not null, contact_name text, phone text not null, email text, state text, district text, gstin text,
  status text not null default 'Invited' check (status in ('Invited', 'Registered', 'Approved', 'Rejected', 'Expired')),
  application_id uuid references public.applications(id),
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create unique index if not exists dealer_referrals_phone_u on public.dealer_referrals (right(regexp_replace(phone, '\D', '', 'g'), 10)) where status in ('Invited', 'Registered');
create unique index if not exists dealer_referrals_gstin_u on public.dealer_referrals (upper(gstin)) where gstin is not null and gstin <> '' and status in ('Invited', 'Registered');
alter table public.dealer_referrals enable row level security;
drop policy if exists dealer_ref_read on public.dealer_referrals;
create policy dealer_ref_read on public.dealer_referrals for select using ((select public.is_staff()) or distributor_id = (select public.my_partner()));
revoke insert, update, delete, truncate on public.dealer_referrals from anon, authenticated;
grant select on public.dealer_referrals to authenticated;
drop trigger if exists audit_dealer_ref on public.dealer_referrals;
create trigger audit_dealer_ref after insert or update on public.dealer_referrals for each row execute function public.audit_row('id');

create or replace function public.refer_dealer(biz text, contact text, ph text, mail text, st text, dist text, gst text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); d text := right(regexp_replace(coalesce(ph, ''), '\D', '', 'g'), 10); rid bigint;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor can refer a dealer'; end if;
  if coalesce(trim(biz), '') = '' or length(d) < 10 then raise exception 'Business name and a 10-digit mobile number are required'; end if;
  if exists (select 1 from public.partners where right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = d or (coalesce(gst, '') <> '' and upper(gstin) = upper(gst))) then
    raise exception 'This dealer is already a registered EarthLabs partner';
  end if;
  if exists (select 1 from public.applications where status not in ('Rejected') and (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = d or (coalesce(gst, '') <> '' and upper(gstin) = upper(gst)))) then
    raise exception 'An application for this dealer already exists';
  end if;
  begin
    insert into public.dealer_referrals (distributor_id, business_name, contact_name, phone, email, state, district, gstin)
    values (me, trim(biz), contact, ph, mail, st, dist, nullif(upper(trim(gst)), '')) returning id into rid;
  exception when unique_violation then raise exception 'This dealer has already been referred';
  end;
  return jsonb_build_object('referral_id', rid, 'referral_code', me, 'link', '/partner/become/?ref=' || me);
end $$;
revoke execute on function public.refer_dealer(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.refer_dealer(text, text, text, text, text, text, text) to authenticated;

-- ============ 3) Order attribution on EarthLabs orders ============
-- EarthLabs orders are now distributor (or direct dealer) purchases from EarthLabs. Dealers who have a distributor order from the distributor instead (section 6).
alter table public.orders add column if not exists order_source text not null default 'direct_dealer' check (order_source in ('direct_dealer', 'distributor_generated'));
alter table public.orders add column if not exists created_by_role text;
alter table public.orders add column if not exists assigned_distributor_id text references public.partners(id);
alter table public.orders add column if not exists territory text;
create index if not exists orders_assigned_dist_idx on public.orders (assigned_distributor_id, created_at desc);

create or replace function public.orders_attribute() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.placed_by := coalesce(new.placed_by, auth.uid());
  new.created_by_role := coalesce(new.created_by_role, public.my_role()::text);
  new.assigned_distributor_id := coalesce(new.assigned_distributor_id, public.relationship_at(new.partner_id));
  new.territory := coalesce(new.territory, (select district from public.partners where id = new.partner_id));
  return new;
end $$;
drop trigger if exists orders_attribute_t on public.orders;
create trigger orders_attribute_t before insert on public.orders for each row execute function public.orders_attribute();

update public.orders o set
  assigned_distributor_id = coalesce(o.assigned_distributor_id, public.relationship_at(o.partner_id, o.created_at::date)),
  territory = coalesce(o.territory, (select district from public.partners where id = o.partner_id)),
  created_by_role = coalesce(o.created_by_role, (select role::text from public.profiles where id = o.placed_by))
where o.assigned_distributor_id is null or o.territory is null or o.created_by_role is null;

-- A dealer who has a distributor orders from that distributor, not from EarthLabs. Everything else in place_order is unchanged.
create or replace function public.place_order(items jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare pid text := public.my_partner(); q jsonb; oid text; l jsonb; free int; res int; lt jsonb; short int := 0; days int; st text; a jsonb; pstatus text;
begin
  if pid is null or public.my_role() not in ('dealer','distributor') then raise exception 'Only partners can place orders'; end if;
  if public.my_role() = 'dealer' and public.relationship_at(pid) is not null then raise exception 'Your orders go to your distributor. Use Order from my distributor'; end if;
  select status, state into pstatus, st from public.partners where id = pid;
  if pstatus <> 'Active' then raise exception 'Your partnership is not active, so you cannot place orders'; end if;
  q := public.order_calc(pid, items);
  select value into lt from public.settings where key = 'lead_time';
  insert into public.orders(partner_id, taxable, discount, net, gst, total, applied)
  values (pid, (q->>'taxable')::numeric, (q->>'discount')::numeric, (q->>'net')::numeric, (q->>'gst')::numeric, (q->>'total')::numeric, q->'applied')
  returning id into oid;
  for l in select * from jsonb_array_elements(q->'lines') loop
    select greatest(coalesce(available,0) - coalesce(reserved,0), 0) into free from public.stock where sku = l->>'sku' for update;
    res := least(coalesce(free,0), (l->>'cartons')::int);
    insert into public.order_lines(order_id, sku, cartons, units, unit_price, amount, reserved_cartons, short_cartons)
    values (oid, l->>'sku', (l->>'cartons')::int, (l->>'units')::int, (l->>'unit')::numeric, (l->>'amt')::numeric, res, (l->>'cartons')::int - res);
    update public.stock set reserved = reserved + res where sku = l->>'sku';
    short := short + ((l->>'cartons')::int - res);
  end loop;
  for a in select * from jsonb_array_elements(q->'applied') loop
    insert into public.scheme_usage(scheme_id, order_id, amount) values (a->>'id', oid, (a->>'amt')::numeric);
  end loop;
  days := (lt->>'confirm')::int + (lt->>'dispatch')::int + case when short > 0 then (lt->>'make')::int else 0 end
        + case when st = 'Gujarat' then (lt->>'transit_in')::int else (lt->>'transit_out')::int end;
  update public.orders set lead_days = days where id = oid;
  perform public.order_event(oid, 'Pending Approval', 'Order placed by partner');
  return oid;
end $$;

-- EarthLabs-issued documents are labelled with the seller; distributor<->dealer money lives in its own tables below.
alter table public.invoices add column if not exists seller_id text not null default 'EARTHLABS';
alter table public.ledger_entries add column if not exists seller_id text not null default 'EARTHLABS';

-- ============ 4) Distributor stock (the distributor fulfils dealer orders from its own stock) ============
create table if not exists public.distributor_stock (
  distributor_id text not null references public.partners(id),
  sku text not null references public.skus(sku),
  batch_ref text not null default 'UNBATCHED',
  on_hand int not null default 0 check (on_hand >= 0),
  primary key (distributor_id, sku, batch_ref)
);
create table if not exists public.distributor_stock_levels (
  distributor_id text not null references public.partners(id),
  sku text not null references public.skus(sku),
  reorder_level int not null default 0 check (reorder_level >= 0),
  primary key (distributor_id, sku)
);
create table if not exists public.distributor_stock_moves (
  id bigint generated always as identity primary key,
  distributor_id text not null references public.partners(id),
  sku text not null, batch_ref text not null default 'UNBATCHED',
  delta int not null check (delta <> 0),
  reason text not null check (reason in ('receipt', 'dispatch', 'return', 'adjustment', 'opening')),
  order_id text, dealer_id text, note text,
  by_user uuid default auth.uid(), at timestamptz not null default now()
);
create unique index if not exists dist_stock_one_receipt on public.distributor_stock_moves (distributor_id, order_id, sku, batch_ref) where reason = 'receipt';
create index if not exists dist_stock_moves_idx on public.distributor_stock_moves (distributor_id, at desc);

-- ============ 5) Dealer orders: dealer -> distributor, fulfilled from distributor stock ============
create sequence if not exists public.dealer_order_seq;
create sequence if not exists public.dealer_dispatch_seq;
create sequence if not exists public.dealer_invoice_seq;

create table if not exists public.dealer_orders (
  id text primary key default ('DO-' || lpad(nextval('public.dealer_order_seq')::text, 6, '0')),
  dealer_id text not null references public.partners(id),
  distributor_id text not null references public.partners(id),
  order_source text not null check (order_source in ('direct_dealer', 'distributor_generated')),
  created_by uuid default auth.uid(), created_by_role text,
  territory text,
  status text not null default 'Submitted' check (status in ('Submitted', 'Accepted', 'Processing', 'Packed', 'Partly Delivered', 'Dispatched', 'Delivered', 'Completed', 'Rejected', 'Cancelled', 'On Hold')),
  prev_status text,
  taxable numeric(14,2) not null, discount numeric(14,2) not null default 0, gst numeric(14,2) not null default 0, total numeric(14,2) not null,
  note text, created_at timestamptz not null default now()
);
create index if not exists dealer_orders_dist_idx on public.dealer_orders (distributor_id, created_at desc);
create index if not exists dealer_orders_dealer_idx on public.dealer_orders (dealer_id, created_at desc);
create table if not exists public.dealer_order_lines (
  order_id text not null references public.dealer_orders(id),
  sku text not null references public.skus(sku),
  units int not null check (units > 0), unit_price numeric(12,4) not null, amount numeric(14,2) not null,
  dispatched_units int not null default 0 check (dispatched_units >= 0),
  primary key (order_id, sku)
);
create table if not exists public.dealer_order_events (
  id bigint generated always as identity primary key,
  order_id text not null references public.dealer_orders(id),
  at timestamptz not null default now(), actor uuid default auth.uid(), status text not null, note text
);
create table if not exists public.dealer_dispatches (
  id text primary key default ('DDC-' || lpad(nextval('public.dealer_dispatch_seq')::text, 6, '0')),
  order_id text not null references public.dealer_orders(id),
  distributor_id text not null references public.partners(id),
  dealer_id text not null references public.partners(id),
  vehicle text, transporter text, driver text, lr_no text,
  dispatched_at timestamptz not null default now(), dispatched_by uuid default auth.uid(),
  delivered_at timestamptz, delivery_confirmed_by uuid
);
create table if not exists public.dealer_dispatch_lines (
  dispatch_id text not null references public.dealer_dispatches(id),
  sku text not null, batch_ref text not null default 'UNBATCHED', units int not null check (units > 0),
  primary key (dispatch_id, sku, batch_ref)
);

-- ============ 6) Dealer credit, dealer invoices and the dealer ledger (distributor <-> dealer only) ============
insert into public.settings(key, value) values
 ('dealer_credit_policy', '{"max_limit": 500000, "max_days": 45, "approval_over": 200000, "high_risk_overdue_days": 30}')
on conflict (key) do nothing;

create table if not exists public.dealer_credit (
  dealer_id text not null references public.partners(id),
  distributor_id text not null references public.partners(id),
  enabled boolean not null default false,
  credit_limit numeric(14,2) not null default 0 check (credit_limit >= 0),
  credit_days int not null default 0 check (credit_days >= 0),
  opening_balance numeric(14,2) not null default 0,
  security_deposit numeric(14,2) not null default 0,
  special_terms text,
  approval_status text not null default 'Approved' check (approval_status in ('Approved', 'Pending', 'Rejected')),
  blocked boolean not null default false,
  updated_by uuid default auth.uid(), updated_at timestamptz not null default now(),
  primary key (dealer_id, distributor_id)
);
create table if not exists public.dealer_invoices (
  id text primary key,
  distributor_id text not null references public.partners(id),
  dealer_id text not null references public.partners(id),
  order_id text not null references public.dealer_orders(id),
  issued_on date not null default current_date, due_on date not null,
  taxable numeric(14,2) not null, gst numeric(14,2) not null default 0, discount numeric(14,2) not null default 0,
  total numeric(14,2) not null check (total >= 0),
  paid numeric(14,2) not null default 0 check (paid >= 0),
  status text not null default 'Unpaid' check (status in ('Unpaid', 'Part paid', 'Paid', 'Cancelled')),
  issued_by uuid default auth.uid(),
  unique (distributor_id, order_id)
);
create index if not exists dealer_inv_dealer_idx on public.dealer_invoices (dealer_id, issued_on desc);
create table if not exists public.dealer_ledger (
  id bigint generated always as identity primary key,
  distributor_id text not null references public.partners(id),
  dealer_id text not null references public.partners(id),
  at timestamptz not null default now(),
  kind text not null check (kind in ('opening', 'invoice', 'payment', 'credit_note', 'debit_note', 'refund', 'advance')),
  ref text, invoice_id text references public.dealer_invoices(id),
  utr text, mode text,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  narration text, by_user uuid default auth.uid(),
  check ((debit > 0) <> (credit > 0))
);
create index if not exists dealer_ledger_idx on public.dealer_ledger (dealer_id, distributor_id, at desc);

-- Row security. Dealer-level money and orders belong to the distributor and the dealer. EarthLabs staff are deliberately NOT included:
-- EarthLabs sees which material went to which dealer through material_trace(), and EarthLabs-level orders, invoices and ledgers as before.
do $$ declare t text; begin
  foreach t in array array['dealer_credit', 'dealer_invoices', 'dealer_ledger', 'dealer_orders', 'dealer_order_events', 'dealer_dispatches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy dealer_credit_read on public.dealer_credit for select using (dealer_id = (select public.my_partner()) or distributor_id = (select public.my_partner()));
create policy dealer_invoices_read on public.dealer_invoices for select using (dealer_id = (select public.my_partner()) or distributor_id = (select public.my_partner()));
create policy dealer_ledger_read on public.dealer_ledger for select using (dealer_id = (select public.my_partner()) or distributor_id = (select public.my_partner()));
create policy dealer_orders_read on public.dealer_orders for select using (dealer_id = (select public.my_partner()) or distributor_id = (select public.my_partner()));
create policy dealer_order_events_read on public.dealer_order_events for select using (exists (select 1 from public.dealer_orders o where o.id = order_id and (o.dealer_id = (select public.my_partner()) or o.distributor_id = (select public.my_partner()))));
create policy dealer_dispatches_read on public.dealer_dispatches for select using (dealer_id = (select public.my_partner()) or distributor_id = (select public.my_partner()));
alter table public.dealer_order_lines enable row level security;
alter table public.dealer_dispatch_lines enable row level security;
alter table public.distributor_stock enable row level security;
alter table public.distributor_stock_levels enable row level security;
alter table public.distributor_stock_moves enable row level security;
revoke insert, update, delete, truncate on public.dealer_order_lines, public.dealer_dispatch_lines, public.distributor_stock, public.distributor_stock_levels, public.distributor_stock_moves from anon, authenticated;
grant select on public.dealer_order_lines, public.dealer_dispatch_lines, public.distributor_stock, public.distributor_stock_levels, public.distributor_stock_moves to authenticated;
drop policy if exists dealer_order_lines_read on public.dealer_order_lines;
create policy dealer_order_lines_read on public.dealer_order_lines for select using (exists (select 1 from public.dealer_orders o where o.id = order_id and (o.dealer_id = (select public.my_partner()) or o.distributor_id = (select public.my_partner()))));
drop policy if exists dealer_dispatch_lines_read on public.dealer_dispatch_lines;
create policy dealer_dispatch_lines_read on public.dealer_dispatch_lines for select using (exists (select 1 from public.dealer_dispatches d where d.id = dispatch_id and (d.dealer_id = (select public.my_partner()) or d.distributor_id = (select public.my_partner()))));
-- stock levels are visible to the distributor and to EarthLabs (consolidated inventory view); stock movements only to the distributor
drop policy if exists distributor_stock_read on public.distributor_stock;
create policy distributor_stock_read on public.distributor_stock for select using ((select public.is_staff()) or distributor_id = (select public.my_partner()));
drop policy if exists distributor_stock_levels_read on public.distributor_stock_levels;
create policy distributor_stock_levels_read on public.distributor_stock_levels for select using ((select public.is_staff()) or distributor_id = (select public.my_partner()));
drop policy if exists distributor_stock_moves_read on public.distributor_stock_moves;
create policy distributor_stock_moves_read on public.distributor_stock_moves for select using (distributor_id = (select public.my_partner()));

drop trigger if exists audit_dealer_credit on public.dealer_credit;
create trigger audit_dealer_credit after insert or update on public.dealer_credit for each row execute function public.audit_row('dealer_id');
drop trigger if exists audit_dealer_invoices on public.dealer_invoices;
create trigger audit_dealer_invoices after insert or update on public.dealer_invoices for each row execute function public.audit_row('id');
drop trigger if exists audit_dealer_orders on public.dealer_orders;
create trigger audit_dealer_orders after insert or update on public.dealer_orders for each row execute function public.audit_row('id');

create or replace function public.no_delete_guard() returns trigger language plpgsql as $$
begin raise exception '% records cannot be deleted or rewritten', tg_table_name; end $$;
drop trigger if exists dealer_ledger_nodel on public.dealer_ledger;
create trigger dealer_ledger_nodel before update or delete on public.dealer_ledger for each row execute function public.no_delete_guard();
drop trigger if exists dealer_invoices_nodel on public.dealer_invoices;
create trigger dealer_invoices_nodel before delete on public.dealer_invoices for each row execute function public.no_delete_guard();
drop trigger if exists dealer_orders_nodel on public.dealer_orders;
create trigger dealer_orders_nodel before delete on public.dealer_orders for each row execute function public.no_delete_guard();
drop trigger if exists dist_stock_moves_nodel on public.distributor_stock_moves;
create trigger dist_stock_moves_nodel before update or delete on public.distributor_stock_moves for each row execute function public.no_delete_guard();

-- ============ 7) Functions ============
create or replace function public.dealer_outstanding(dealer text, dist text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(debit - credit), 0) from public.dealer_ledger where dealer_id = dealer and distributor_id = dist $$;
revoke execute on function public.dealer_outstanding(text, text) from public, anon, authenticated;

-- Distributor stock receipt: when EarthLabs delivers the distributor's purchase order, the goods enter its batch-wise stock automatically.
create or replace function public.distributor_receive_on_delivery() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; b text;
begin
  if new.status = 'Delivered' and old.status is distinct from 'Delivered' and exists (select 1 from public.partners where id = new.partner_id and type_code <> 'DLR') then
    select coalesce(nullif(batch_ref, ''), 'UNBATCHED') into b from public.dispatch_notes where order_id = new.id order by id desc limit 1;
    b := coalesce(b, 'UNBATCHED');
    for r in select sku, units from public.order_lines where order_id = new.id loop
      begin
        insert into public.distributor_stock_moves(distributor_id, sku, batch_ref, delta, reason, order_id, note) values (new.partner_id, r.sku, b, r.units, 'receipt', new.id, 'Received from EarthLabs order ' || new.id);
      exception when unique_violation then continue;
      end;
      insert into public.distributor_stock(distributor_id, sku, batch_ref, on_hand) values (new.partner_id, r.sku, b, r.units)
      on conflict (distributor_id, sku, batch_ref) do update set on_hand = public.distributor_stock.on_hand + excluded.on_hand;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists orders_distributor_receive_t on public.orders;
create trigger orders_distributor_receive_t after update of status on public.orders for each row execute function public.distributor_receive_on_delivery();

create or replace function public.adjust_distributor_stock(s text, batch text, delta_ int, why text, opening boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); b text := coalesce(nullif(trim(batch), ''), 'UNBATCHED');
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor manages its stock'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'A reason is required for every stock change'; end if;
  if delta_ is null or delta_ = 0 then raise exception 'Enter a quantity'; end if;
  insert into public.distributor_stock(distributor_id, sku, batch_ref, on_hand) values (me, s, b, 0) on conflict do nothing;
  update public.distributor_stock set on_hand = on_hand + delta_ where distributor_id = me and sku = s and batch_ref = b;
  insert into public.distributor_stock_moves(distributor_id, sku, batch_ref, delta, reason, note) values (me, s, b, delta_, case when opening then 'opening' else 'adjustment' end, why);
end $$;
revoke execute on function public.adjust_distributor_stock(text, text, int, text, boolean) from public, anon;
grant execute on function public.adjust_distributor_stock(text, text, int, text, boolean) to authenticated;

create or replace function public.set_reorder_level(s text, lvl int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor manages its stock'; end if;
  insert into public.distributor_stock_levels(distributor_id, sku, reorder_level) values (public.my_partner(), s, greatest(lvl, 0))
  on conflict (distributor_id, sku) do update set reorder_level = excluded.reorder_level;
end $$;
revoke execute on function public.set_reorder_level(text, int) from public, anon;
grant execute on function public.set_reorder_level(text, int) to authenticated;

-- Place a dealer order with the distributor (dealer ordering itself, or the distributor creating it on the dealer's behalf)
create or replace function public._new_dealer_order(dealer text, dist text, items jsonb, src text, note_ text) returns text
language plpgsql security definer set search_path = public as $$
declare q jsonb; oid text; l jsonb;
begin
  if (select status from public.partners where id = dealer) is distinct from 'Active' then raise exception 'This dealer is not active'; end if;
  q := public.order_calc(dealer, items);
  insert into public.dealer_orders(dealer_id, distributor_id, order_source, created_by_role, territory, taxable, discount, gst, total, note)
  values (dealer, dist, src, public.my_role()::text, (select district from public.partners where id = dealer), (q->>'taxable')::numeric, (q->>'discount')::numeric, (q->>'gst')::numeric, (q->>'total')::numeric, note_)
  returning id into oid;
  for l in select * from jsonb_array_elements(q->'lines') loop
    insert into public.dealer_order_lines(order_id, sku, units, unit_price, amount) values (oid, l->>'sku', (l->>'units')::int, (l->>'unit')::numeric, (l->>'amt')::numeric);
  end loop;
  insert into public.dealer_order_events(order_id, status, note) values (oid, 'Submitted', note_);
  perform public.notify_partner(dist, 'New dealer order ' || oid, 'A dealer order is waiting for you in Distributor business.', '/distributor/');
  return oid;
end $$;
revoke execute on function public._new_dealer_order(text, text, jsonb, text, text) from public, anon, authenticated;

create or replace function public.place_dealer_order(items jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); dist text := public.relationship_at(public.my_partner());
begin
  if public.my_role() <> 'dealer' then raise exception 'Only a dealer can use this'; end if;
  if dist is null then raise exception 'No distributor is assigned to you yet. EarthLabs will link you to one'; end if;
  return public._new_dealer_order(me, dist, items, 'direct_dealer', 'Order placed by dealer');
end $$;
revoke execute on function public.place_dealer_order(jsonb) from public, anon;
grant execute on function public.place_dealer_order(jsonb) to authenticated;

create or replace function public.place_dealer_order_for(dealer text, items jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner();
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor can place an order on behalf of a dealer'; end if;
  if public.relationship_at(dealer) is distinct from me then raise exception 'That dealer is not assigned to you'; end if;
  return public._new_dealer_order(dealer, me, items, 'distributor_generated', 'Order created by distributor ' || me || ' on behalf of the dealer');
end $$;
revoke execute on function public.place_dealer_order_for(text, jsonb) from public, anon;
grant execute on function public.place_dealer_order_for(text, jsonb) to authenticated;

-- Status changes by the distributor (the dealer may cancel while the order is still Submitted)
create or replace function public.dealer_order_action(oid text, act text, why text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o public.dealer_orders; me text := public.my_partner(); nxt text; role_ text := public.my_role()::text;
begin
  select * into o from public.dealer_orders where id = oid for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if act = 'cancel' and role_ = 'dealer' and o.dealer_id = me and o.status = 'Submitted' then nxt := 'Cancelled';
  elsif role_ = 'distributor' and o.distributor_id = me then
    nxt := case
      when act = 'accept' and o.status = 'Submitted' then 'Accepted'
      when act = 'reject' and o.status = 'Submitted' then 'Rejected'
      when act = 'process' and o.status = 'Accepted' then 'Processing'
      when act = 'pack' and o.status in ('Accepted', 'Processing') then 'Packed'
      when act = 'hold' and o.status in ('Submitted', 'Accepted', 'Processing', 'Packed') then 'On Hold'
      when act = 'resume' and o.status = 'On Hold' then coalesce(o.prev_status, 'Accepted')
      when act = 'cancel' and o.status in ('Submitted', 'Accepted', 'Processing', 'Packed', 'On Hold') then 'Cancelled'
      when act = 'complete' and o.status = 'Delivered' then 'Completed'
      else null end;
  else raise exception 'Not allowed'; end if;
  if nxt is null then raise exception 'An order that is % cannot be %', o.status, act; end if;
  if nxt in ('Rejected', 'Cancelled', 'On Hold') and coalesce(trim(why), '') = '' then raise exception 'A reason is required'; end if;
  update public.dealer_orders set status = nxt, prev_status = case when nxt = 'On Hold' then o.status else prev_status end where id = oid;
  insert into public.dealer_order_events(order_id, status, note) values (oid, nxt, why);
  perform public.notify_partner(o.dealer_id, 'Order ' || oid || ': ' || nxt, coalesce(why, 'Your order status changed to ' || nxt), '/orders/');
end $$;
revoke execute on function public.dealer_order_action(text, text, text) from public, anon;
grant execute on function public.dealer_order_action(text, text, text) to authenticated;

-- Dispatch from the distributor's own batch-wise stock. Several partial dispatches per order are supported.
-- lines: [{"sku": "...", "units": 100, "batch_ref": "EL-20261201-001"}]
create or replace function public.dispatch_dealer_order(oid text, lines jsonb, vehicle_ text, transporter_ text, driver_ text, lr text) returns text
language plpgsql security definer set search_path = public as $$
declare o public.dealer_orders; me text := public.my_partner(); l record; did text; ol public.dealer_order_lines; b text; have int; total_left int; tot int; lvl int; nm text;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only the distributor dispatches dealer orders'; end if;
  select * into o from public.dealer_orders where id = oid for update;
  if o.id is null or o.distributor_id <> me then raise exception 'That order is not yours to fulfil'; end if;
  if o.status not in ('Accepted', 'Processing', 'Packed', 'Partly Delivered') then raise exception 'An order that is % cannot be dispatched', o.status; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) = 0 then raise exception 'Choose what to dispatch'; end if;
  did := 'DDC-' || lpad(nextval('public.dealer_dispatch_seq')::text, 6, '0');
  insert into public.dealer_dispatches(id, order_id, distributor_id, dealer_id, vehicle, transporter, driver, lr_no)
  values (did, oid, me, o.dealer_id, nullif(trim(vehicle_), ''), nullif(trim(transporter_), ''), nullif(trim(driver_), ''), nullif(trim(lr), ''));
  for l in select x.sku, x.units, x.batch_ref from jsonb_to_recordset(lines) as x(sku text, units int, batch_ref text) loop
    if l.units is null or l.units <= 0 then raise exception 'Units must be at least 1'; end if;
    select * into ol from public.dealer_order_lines where order_id = oid and sku = l.sku for update;
    if ol.order_id is null then raise exception 'Product % is not on this order', l.sku; end if;
    if ol.dispatched_units + l.units > ol.units then raise exception 'Cannot dispatch % units of %: only % are pending', l.units, l.sku, ol.units - ol.dispatched_units; end if;
    b := coalesce(nullif(trim(l.batch_ref), ''), 'UNBATCHED');
    select on_hand into have from public.distributor_stock where distributor_id = me and sku = l.sku and batch_ref = b for update;
    if coalesce(have, 0) < l.units then raise exception 'Not enough stock of % in batch % (have %, need %). Order from EarthLabs to restock.', l.sku, b, coalesce(have, 0), l.units; end if;
    update public.distributor_stock set on_hand = on_hand - l.units where distributor_id = me and sku = l.sku and batch_ref = b;
    insert into public.distributor_stock_moves(distributor_id, sku, batch_ref, delta, reason, order_id, dealer_id, note) values (me, l.sku, b, -l.units, 'dispatch', oid, o.dealer_id, 'Dispatch ' || did);
    insert into public.dealer_dispatch_lines(dispatch_id, sku, batch_ref, units) values (did, l.sku, b, l.units)
      on conflict (dispatch_id, sku, batch_ref) do update set units = public.dealer_dispatch_lines.units + excluded.units;
    update public.dealer_order_lines set dispatched_units = dispatched_units + l.units where order_id = oid and sku = l.sku;
    -- low stock alert to the distributor
    select coalesce(sum(on_hand), 0) into tot from public.distributor_stock where distributor_id = me and sku = l.sku;
    select reorder_level into lvl from public.distributor_stock_levels where distributor_id = me and sku = l.sku;
    if lvl is not null and tot <= lvl then
      select name into nm from public.skus where sku = l.sku;
      perform public.notify_partner(me, 'Low stock: ' || coalesce(nm, l.sku), 'Only ' || tot || ' units left (reorder level ' || lvl || '). Place a purchase order with EarthLabs.', '/distributor/');
    end if;
  end loop;
  select coalesce(sum(units - dispatched_units), 0) into total_left from public.dealer_order_lines where order_id = oid;
  update public.dealer_orders set status = case when total_left = 0 then 'Dispatched' else 'Partly Delivered' end where id = oid;
  insert into public.dealer_order_events(order_id, status, note) values (oid, case when total_left = 0 then 'Dispatched' else 'Partly Delivered' end, 'Challan ' || did || case when total_left > 0 then ' (' || total_left || ' units pending)' else '' end);
  perform public.notify_partner(o.dealer_id, 'Order ' || oid || ' dispatched', 'Delivery challan ' || did || ' is on its way.', '/orders/');
  return did;
end $$;
revoke execute on function public.dispatch_dealer_order(text, jsonb, text, text, text, text) from public, anon;
grant execute on function public.dispatch_dealer_order(text, jsonb, text, text, text, text) to authenticated;

-- Delivery confirmation by the distributor or the dealer. When everything is dispatched and every challan is delivered, the order is Delivered.
create or replace function public.confirm_dealer_delivery(did text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.dealer_dispatches; left_ int; open_ int;
begin
  select * into d from public.dealer_dispatches where id = did for update;
  if d.id is null or not (d.distributor_id = public.my_partner() or d.dealer_id = public.my_partner()) then raise exception 'Not allowed'; end if;
  if d.delivered_at is not null then return; end if;
  update public.dealer_dispatches set delivered_at = now(), delivery_confirmed_by = auth.uid() where id = did;
  select coalesce(sum(units - dispatched_units), 0) into left_ from public.dealer_order_lines where order_id = d.order_id;
  select count(*) into open_ from public.dealer_dispatches where order_id = d.order_id and delivered_at is null;
  if left_ = 0 and open_ = 0 then
    update public.dealer_orders set status = 'Delivered' where id = d.order_id;
    insert into public.dealer_order_events(order_id, status, note) values (d.order_id, 'Delivered', 'All challans delivered');
  else
    insert into public.dealer_order_events(order_id, status, note) values (d.order_id, 'Partly Delivered', 'Challan ' || did || ' delivered');
  end if;
end $$;
revoke execute on function public.confirm_dealer_delivery(text) from public, anon;
grant execute on function public.confirm_dealer_delivery(text) to authenticated;

-- What EarthLabs sees: which material (SKU and batch) went to which dealer. No prices, payments or credit.
create or replace function public.material_trace(q text default '') returns table(dispatched_at timestamptz, challan text, distributor_id text, distributor text, dealer_id text, dealer text, sku text, product text, batch_ref text, units int, delivered boolean)
language sql stable security definer set search_path = public as $$
  select d.dispatched_at, d.id, d.distributor_id, pd.name, d.dealer_id, pl.name, l.sku, k.name, l.batch_ref, l.units, d.delivered_at is not null
  from public.dealer_dispatches d
  join public.dealer_dispatch_lines l on l.dispatch_id = d.id
  join public.partners pd on pd.id = d.distributor_id join public.partners pl on pl.id = d.dealer_id left join public.skus k on k.sku = l.sku
  where public.is_staff() and (coalesce(q, '') = '' or l.batch_ref ilike '%' || q || '%' or d.dealer_id ilike '%' || q || '%' or d.distributor_id ilike '%' || q || '%' or l.sku ilike '%' || q || '%' or pl.name ilike '%' || q || '%')
  order by d.dispatched_at desc limit 1000 $$;
revoke execute on function public.material_trace(text) from public, anon;
grant execute on function public.material_trace(text) to authenticated;

-- Dealer credit
create or replace function public.set_dealer_credit(dealer text, en boolean, lim numeric, days int, opening numeric, deposit numeric, terms text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); pol jsonb; st text := 'Approved'; ex public.dealer_credit;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only the distributor manages dealer credit'; end if;
  if public.relationship_at(dealer) is distinct from me then raise exception 'That dealer is not assigned to you'; end if;
  select value into pol from public.settings where key = 'dealer_credit_policy';
  if lim > (pol->>'max_limit')::numeric then raise exception 'Credit limit is above the EarthLabs maximum of %', pol->>'max_limit'; end if;
  if days > (pol->>'max_days')::int then raise exception 'Credit period is above the EarthLabs maximum of % days', pol->>'max_days'; end if;
  if lim > (pol->>'approval_over')::numeric then st := 'Pending'; end if;
  select * into ex from public.dealer_credit where dealer_id = dealer and distributor_id = me;
  if ex.dealer_id is null then
    insert into public.dealer_credit(dealer_id, distributor_id, enabled, credit_limit, credit_days, opening_balance, security_deposit, special_terms, approval_status)
    values (dealer, me, en and st = 'Approved', lim, days, coalesce(opening, 0), coalesce(deposit, 0), terms, st);
    if coalesce(opening, 0) > 0 then
      insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, debit, narration) values (me, dealer, 'opening', 'OPENING', opening, 'Opening balance');
    end if;
  else
    update public.dealer_credit set enabled = en and st = 'Approved', credit_limit = lim, credit_days = days, security_deposit = coalesce(deposit, 0), special_terms = terms,
      approval_status = st, updated_by = auth.uid(), updated_at = now() where dealer_id = dealer and distributor_id = me;
  end if;
  if st = 'Pending' then
    insert into public.change_requests(kind, payload, summary)
    values ('dealer_credit', jsonb_build_object('dealer_id', dealer, 'distributor_id', me, 'limit', lim, 'days', days, 'enable', en), 'Dealer credit limit ' || lim || ' for ' || dealer || ' needs approval');
  end if;
  return st;
end $$;
revoke execute on function public.set_dealer_credit(text, boolean, numeric, int, numeric, numeric, text) from public, anon;
grant execute on function public.set_dealer_credit(text, boolean, numeric, int, numeric, numeric, text) to authenticated;

-- EarthLabs approves or rejects a credit exception above the threshold (Super Admin). The limit is policy; the dealer's account stays with the distributor.
create or replace function public.decide_dealer_credit(dealer text, dist text, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super() then raise exception 'Only Super Admin approves credit exceptions'; end if;
  update public.dealer_credit set approval_status = case when approve then 'Approved' else 'Rejected' end, enabled = approve
  where dealer_id = dealer and distributor_id = dist;
end $$;
revoke execute on function public.decide_dealer_credit(text, text, boolean) from public, anon;
grant execute on function public.decide_dealer_credit(text, text, boolean) to authenticated;

create or replace function public.set_dealer_credit_block(dealer text, blocked_ boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'distributor' or public.relationship_at(dealer) is distinct from public.my_partner() then raise exception 'That dealer is not assigned to you'; end if;
  update public.dealer_credit set blocked = blocked_, updated_at = now() where dealer_id = dealer and distributor_id = public.my_partner();
end $$;
revoke execute on function public.set_dealer_credit_block(text, boolean) from public, anon;
grant execute on function public.set_dealer_credit_block(text, boolean) to authenticated;

create or replace function public.dealer_credit_position(dealer text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare dist text := public.relationship_at(dealer); c public.dealer_credit; o numeric; od numeric;
begin
  if not (dealer = public.my_partner() or dist = public.my_partner()) then raise exception 'Not allowed'; end if;
  select * into c from public.dealer_credit where dealer_id = dealer and distributor_id = dist;
  o := public.dealer_outstanding(dealer, dist);
  select coalesce(sum(total - paid), 0) into od from public.dealer_invoices where dealer_id = dealer and distributor_id = dist and status in ('Unpaid', 'Part paid') and due_on < current_date;
  return jsonb_build_object('distributor_id', dist, 'enabled', coalesce(c.enabled, false), 'blocked', coalesce(c.blocked, false), 'approval', c.approval_status,
    'limit', coalesce(c.credit_limit, 0), 'days', coalesce(c.credit_days, 0), 'outstanding', o, 'overdue', od,
    'available', greatest(coalesce(c.credit_limit, 0) - o, 0), 'utilisation_pct', case when coalesce(c.credit_limit, 0) > 0 then round(o / c.credit_limit * 100, 1) else 0 end);
end $$;
revoke execute on function public.dealer_credit_position(text) from public, anon;
grant execute on function public.dealer_credit_position(text) to authenticated;

-- Distributor invoices the dealer (its own document, separate from EarthLabs invoices)
create or replace function public.issue_dealer_invoice(oid text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); o public.dealer_orders; c public.dealer_credit; inv text; pos jsonb; due date;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor issues dealer invoices'; end if;
  select * into o from public.dealer_orders where id = oid;
  if o.id is null or o.distributor_id <> me then raise exception 'That order is not yours to fulfil'; end if;
  if o.status in ('Submitted', 'Rejected', 'Cancelled') then raise exception 'Accept the order before invoicing it (status: %)', o.status; end if;
  if exists (select 1 from public.dealer_invoices where distributor_id = me and order_id = oid) then raise exception 'This order already has a dealer invoice'; end if;
  select * into c from public.dealer_credit where dealer_id = o.dealer_id and distributor_id = me;
  pos := public.dealer_credit_position(o.dealer_id);
  if coalesce(c.blocked, false) then raise exception 'Credit for this dealer is blocked'; end if;
  if coalesce(c.enabled, false) and (pos->>'outstanding')::numeric + o.total > c.credit_limit then
    raise exception 'This invoice exceeds the dealer''s available credit (limit %, outstanding %). Collect payment or ask EarthLabs for a credit exception.', c.credit_limit, pos->>'outstanding';
  end if;
  due := current_date + case when coalesce(c.enabled, false) then c.credit_days else 0 end;
  inv := 'DI/' || right(me, 5) || '/' || lpad(nextval('public.dealer_invoice_seq')::text, 6, '0');
  insert into public.dealer_invoices(id, distributor_id, dealer_id, order_id, due_on, taxable, gst, discount, total)
  values (inv, me, o.dealer_id, oid, due, o.taxable, o.gst, o.discount, o.total);
  insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, invoice_id, debit, narration) values (me, o.dealer_id, 'invoice', inv, inv, o.total, 'Invoice for order ' || oid);
  return inv;
end $$;
revoke execute on function public.issue_dealer_invoice(text) from public, anon;
grant execute on function public.issue_dealer_invoice(text) to authenticated;

create or replace function public.record_dealer_payment(dealer text, amt numeric, mode_ text, utr_ text, inv_id text default null, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); left_ numeric := amt; r record; use_ numeric;
begin
  if public.my_role() <> 'distributor' or public.relationship_at(dealer) is distinct from me then raise exception 'That dealer is not assigned to you'; end if;
  if amt is null or amt <= 0 then raise exception 'Enter a payment amount'; end if;
  for r in select id, total, paid from public.dealer_invoices
           where dealer_id = dealer and distributor_id = me and status in ('Unpaid', 'Part paid') and (inv_id is null or id = inv_id) order by issued_on, id loop
    exit when left_ <= 0;
    use_ := least(left_, r.total - r.paid);
    update public.dealer_invoices set paid = paid + use_, status = case when paid + use_ >= total then 'Paid' else 'Part paid' end where id = r.id;
    insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, invoice_id, utr, mode, credit, narration) values (me, dealer, 'payment', coalesce(utr_, 'PAYMENT'), r.id, utr_, mode_, use_, coalesce(note, 'Payment received'));
    left_ := left_ - use_;
  end loop;
  if left_ > 0 then
    insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, utr, mode, credit, narration) values (me, dealer, 'advance', coalesce(utr_, 'ADVANCE'), utr_, mode_, left_, coalesce(note, 'Advance / unallocated payment'));
  end if;
end $$;
revoke execute on function public.record_dealer_payment(text, numeric, text, text, text, text) from public, anon;
grant execute on function public.record_dealer_payment(text, numeric, text, text, text, text) to authenticated;

create or replace function public.distributor_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := public.my_partner(); res jsonb;
begin
  if public.my_role() <> 'distributor' then raise exception 'Distributor dashboard is for distributors'; end if;
  select jsonb_build_object(
    'dealers', (select count(*) from public.partners where parent_id = me),
    'active_dealers', (select count(*) from public.partners where parent_id = me and status = 'Active'),
    'orders_total', (select count(*) from public.dealer_orders where distributor_id = me),
    'orders_direct', (select count(*) from public.dealer_orders where distributor_id = me and order_source = 'direct_dealer'),
    'orders_generated', (select count(*) from public.dealer_orders where distributor_id = me and order_source = 'distributor_generated'),
    'pending_fulfilment', (select count(*) from public.dealer_orders where distributor_id = me and status in ('Submitted', 'Accepted', 'Processing', 'Packed', 'Partly Delivered')),
    'billed', (select coalesce(sum(total), 0) from public.dealer_invoices where distributor_id = me and status <> 'Cancelled'),
    'collected', (select coalesce(sum(paid), 0) from public.dealer_invoices where distributor_id = me),
    'outstanding', (select coalesce(sum(debit - credit), 0) from public.dealer_ledger where distributor_id = me),
    'overdue', (select coalesce(sum(total - paid), 0) from public.dealer_invoices where distributor_id = me and status in ('Unpaid', 'Part paid') and due_on < current_date),
    'credit_exposure', (select coalesce(sum(credit_limit), 0) from public.dealer_credit where distributor_id = me and enabled and not blocked),
    'low_stock', (select count(*) from public.distributor_stock_levels v where v.distributor_id = me and v.reorder_level > 0 and coalesce((select sum(on_hand) from public.distributor_stock s where s.distributor_id = me and s.sku = v.sku), 0) <= v.reorder_level)
  ) into res;
  return res;
end $$;
revoke execute on function public.distributor_dashboard() from public, anon;
grant execute on function public.distributor_dashboard() to authenticated;
