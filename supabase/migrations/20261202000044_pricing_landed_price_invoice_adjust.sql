-- Pricing model: one landed price for the dealer, a service commission for the distributor, MRP as the ceiling.
--   dealer price (ex GST)      = MRP / 1.18 x (1 - dealer margin)            same from EarthLabs or from a distributor
--   distributor buying price   = dealer price x (1 - distributor commission)  8 to 10 percent for advance payment, credit and delivery
--   dealer invoice             = standard price, but the distributor may raise or lower it per product, never above MRP
-- The DST margin set in the catalogue is therefore the distributor's commission on the dealer price (it used to be taken off the base,
-- which made the distributor buy at 92 percent and sell at 80 percent).

create or replace function public.dealer_margin_pct(s text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select m.margin_pct from public.sku_margins m where m.sku = k.sku and m.type_code = 'DLR'),
                  (select d.margin_pct from public.margin_slabs d where d.type_code = 'DLR' and d.slab = k.slab), 0)
  from public.skus k where k.sku = s
$$;
revoke execute on function public.dealer_margin_pct(text) from public, anon;
grant execute on function public.dealer_margin_pct(text) to authenticated;

create or replace function public.unit_price(p text, s text) returns numeric
language sql stable security definer set search_path = public as $$
  select round(k.mrp / 1.18
         * case when pt.type_code = 'DST'
                then (1 - public.dealer_margin_pct(k.sku) / 100.0) * (1 - coalesce(m.margin_pct, d.margin_pct, 0) / 100.0)
                else (1 - coalesce(m.margin_pct, d.margin_pct, 0) / 100.0) end, 4)
  from public.skus k
  join public.partners pt on pt.id = p
  left join public.sku_margins m on m.sku = k.sku and m.type_code = pt.type_code
  left join public.margin_slabs d on d.type_code = pt.type_code and d.slab = k.slab
  where k.sku = s
$$;

create or replace function public.price_list()
 returns table(sku text, name text, category text, mrp numeric, status text, type_code text, margin_pct numeric, price numeric)
 language sql stable security definer set search_path = public as $$
  select k.sku, k.name, k.category, k.mrp, k.status, t.code,
         coalesce(m.margin_pct, d.margin_pct, 0),
         round(k.mrp / 1.18
               * case when t.code = 'DST' then (1 - public.dealer_margin_pct(k.sku) / 100.0) else 1 end
               * (1 - coalesce(m.margin_pct, d.margin_pct, 0) / 100.0), 4)
  from public.skus k cross join public.partner_types t
  left join public.sku_margins m on m.sku = k.sku and m.type_code = t.code
  left join public.margin_slabs d on d.type_code = t.code and d.slab = k.slab
  where public.my_role() in ('super_admin','sales','accounts') and t.code <> 'INS' and coalesce(m.margin_pct, d.margin_pct) is not null
  order by k.sku, t.level
$$;

-- Lines of a dealer invoice (what the distributor actually billed per product).
create table if not exists public.dealer_invoice_lines (
  invoice_id text not null references public.dealer_invoices(id),
  sku text not null, units int not null check (units > 0),
  unit_price numeric(12,4) not null check (unit_price > 0), std_price numeric(12,4) not null, amount numeric(14,2) not null,
  primary key (invoice_id, sku)
);
alter table public.dealer_invoice_lines enable row level security;
drop policy if exists dil_read on public.dealer_invoice_lines;
create policy dil_read on public.dealer_invoice_lines for select using (exists (select 1 from public.dealer_invoices i where i.id = invoice_id));

-- The dealer says "I have paid"; the distributor confirms by recording the receipt.
alter table public.dealer_invoices add column if not exists dealer_marked_on timestamptz, add column if not exists dealer_marked_utr text, add column if not exists dealer_marked_mode text;

drop function if exists public.issue_dealer_invoice(text);
create or replace function public.issue_dealer_invoice(oid text, prices jsonb default null) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); o public.dealer_orders; inv text; l record; px numeric; tx numeric := 0; disc numeric; net numeric; g numeric; lns jsonb := '[]'; x jsonb;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor issues dealer invoices'; end if;
  select * into o from public.dealer_orders where id = oid;
  if o.id is null or o.distributor_id <> me then raise exception 'That order is not yours to fulfil'; end if;
  if o.status in ('Submitted', 'Rejected', 'Cancelled') then raise exception 'Accept the order before invoicing it (status: %)', o.status; end if;
  if exists (select 1 from public.dealer_invoices where distributor_id = me and order_id = oid) then raise exception 'This order already has a dealer invoice'; end if;
  if prices is not null and jsonb_typeof(prices) <> 'object' then raise exception 'Prices must be given per product'; end if;
  for l in select ol.sku, ol.units, ol.unit_price, k.mrp from public.dealer_order_lines ol join public.skus k on k.sku = ol.sku where ol.order_id = oid loop
    px := l.unit_price;
    if prices ? l.sku and nullif(prices->>l.sku, '') is not null then px := (prices->>l.sku)::numeric; end if;
    if px <= 0 then raise exception 'Enter a price above zero for %', l.sku; end if;
    if round(px * 1.18, 2) > l.mrp then raise exception 'Price for % is above the MRP: the dealer cannot be billed more than Rs % per unit including GST', l.sku, l.mrp; end if;
    tx := tx + round(l.units * px, 2);
    lns := lns || jsonb_build_object('sku', l.sku, 'units', l.units, 'px', px, 'std', l.unit_price, 'amt', round(l.units * px, 2));
  end loop;
  disc := least(o.discount, tx); net := tx - disc; g := round(net * 0.18, 2);
  inv := 'DI/' || right(me, 5) || '/' || lpad(nextval('public.dealer_invoice_seq')::text, 6, '0');
  insert into public.dealer_invoices(id, distributor_id, dealer_id, order_id, due_on, taxable, gst, discount, total)
  values (inv, me, o.dealer_id, oid, current_date, tx, g, disc, net + g);
  for x in select * from jsonb_array_elements(lns) loop
    insert into public.dealer_invoice_lines(invoice_id, sku, units, unit_price, std_price, amount) values (inv, x->>'sku', (x->>'units')::int, (x->>'px')::numeric, (x->>'std')::numeric, (x->>'amt')::numeric);
  end loop;
  insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, invoice_id, debit, narration) values (me, o.dealer_id, 'invoice', inv, inv, net + g, 'Invoice for order ' || oid);
  return inv;
end $$;
revoke execute on function public.issue_dealer_invoice(text, jsonb) from public, anon;
grant execute on function public.issue_dealer_invoice(text, jsonb) to authenticated;

create or replace function public.dealer_mark_paid(inv_id text, utr_ text default null, mode_ text default null) returns void
language plpgsql security definer set search_path = public as $$
declare i public.dealer_invoices;
begin
  if public.my_role() <> 'dealer' then raise exception 'Only a dealer marks an invoice as paid'; end if;
  select * into i from public.dealer_invoices where id = inv_id and dealer_id = public.my_partner();
  if i.id is null then raise exception 'That invoice is not yours'; end if;
  if i.status not in ('Unpaid', 'Part paid') then raise exception 'This invoice has nothing pending'; end if;
  update public.dealer_invoices set dealer_marked_on = now(), dealer_marked_utr = nullif(utr_, ''), dealer_marked_mode = nullif(mode_, '') where id = inv_id;
  perform public.notify_partner(i.distributor_id, 'Dealer marked ' || inv_id || ' as paid',
    i.dealer_id || ' says it has paid ' || inv_id || coalesce(' (ref ' || nullif(utr_, '') || ')', '') || '. Please confirm by recording the payment.', '/distributor/');
end $$;
revoke execute on function public.dealer_mark_paid(text, text, text) from public, anon;
grant execute on function public.dealer_mark_paid(text, text, text) to authenticated;

-- Recording a receipt clears the dealer's "I have paid" flag once the invoice is settled.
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
    update public.dealer_invoices set paid = paid + use_, status = case when paid + use_ >= total then 'Paid' else 'Part paid' end,
           dealer_marked_on = case when paid + use_ >= total then null else dealer_marked_on end where id = r.id;
    insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, invoice_id, utr, mode, credit, narration) values (me, dealer, 'payment', coalesce(utr_, 'PAYMENT'), r.id, utr_, mode_, use_, coalesce(note, 'Payment received'));
    left_ := left_ - use_;
  end loop;
  if left_ > 0 then
    insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, utr, mode, credit, narration) values (me, dealer, 'advance', coalesce(utr_, 'ADVANCE'), utr_, mode_, left_, coalesce(note, 'Advance / unallocated payment'));
  end if;
end $$;
