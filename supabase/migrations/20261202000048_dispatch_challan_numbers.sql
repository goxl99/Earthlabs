-- Dispatch records the EarthLabs challan number the goods came on and the distributor's own challan number.
alter table public.dealer_dispatches add column if not exists source_challan_no text;
drop function if exists public.dispatch_dealer_order(text, jsonb, text, text, text, text);
create or replace function public.dispatch_dealer_order(oid text, lines jsonb, vehicle_ text, transporter_ text, driver_ text, lr text, src_challan_ text default null, own_challan_ text default null) returns text
language plpgsql security definer set search_path = public as $$
declare o public.dealer_orders; me text := public.my_partner(); l record; did text; ol public.dealer_order_lines; b text; have int; total_left int; tot int; lvl int; nm text;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only the distributor dispatches dealer orders'; end if;
  select * into o from public.dealer_orders where id = oid for update;
  if o.id is null or o.distributor_id <> me then raise exception 'That order is not yours to fulfil'; end if;
  if o.status not in ('Accepted', 'Processing', 'Packed', 'Partly Delivered') then raise exception 'An order that is % cannot be dispatched', o.status; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) = 0 then raise exception 'Choose what to dispatch'; end if;
  did := 'DDC-' || lpad(nextval('public.dealer_dispatch_seq')::text, 6, '0');
  insert into public.dealer_dispatches(id, order_id, distributor_id, dealer_id, vehicle, transporter, driver, lr_no, source_challan_no, doc_no)
  values (did, oid, me, o.dealer_id, nullif(trim(vehicle_), ''), nullif(trim(transporter_), ''), nullif(trim(driver_), ''), nullif(trim(lr), ''), nullif(left(trim(src_challan_), 60), ''), nullif(left(trim(own_challan_), 60), ''));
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
  perform public.notify_partner(o.dealer_id, 'Order ' || oid || ' dispatched', 'Delivery challan ' || coalesce(nullif(trim(own_challan_), ''), did) || ' is on its way.', '/orders/');
  return did;
end $$;
revoke execute on function public.dispatch_dealer_order(text, jsonb, text, text, text, text, text, text) from public, anon;
grant execute on function public.dispatch_dealer_order(text, jsonb, text, text, text, text, text, text) to authenticated;
create or replace function public.dealer_trade_doc(k text, doc_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := public.my_partner(); issuer text; cp text; o public.dealer_orders; i public.dealer_invoices; dp public.dealer_dispatches;
        d jsonb; ls jsonb; num text; br jsonb; ist text; cst text; intra boolean;
begin
  if auth.uid() is null or me is null then raise exception 'Sign in first'; end if;
  if k = 'dpo' then
    select * into o from public.dealer_orders where id = doc_id;
    if o.id is null then raise exception 'Document not found'; end if;
    issuer := o.dealer_id; cp := o.distributor_id; num := o.id;
    d := jsonb_build_object('date', o.created_at::date, 'status', o.status, 'taxable', o.taxable, 'discount', o.discount, 'gst', o.gst, 'total', o.total, 'order_id', o.id);
    select coalesce(jsonb_agg(jsonb_build_object('sku', l.sku, 'name', s.name, 'hsn', coalesce(s.hsn, '340130'), 'cartons', l.units / greatest(s.pack_size, 1), 'units', l.units, 'unit_price', l.unit_price, 'amount', l.amount, 'mrp', s.mrp) order by l.sku), '[]')
      into ls from public.dealer_order_lines l join public.skus s on s.sku = l.sku where l.order_id = o.id;
  elsif k = 'dinvoice' then
    select * into i from public.dealer_invoices where id = doc_id;
    if i.id is null then raise exception 'Document not found'; end if;
    issuer := i.distributor_id; cp := i.dealer_id; num := coalesce(nullif(i.doc_no, ''), i.id);
    select state into ist from public.partners where id = issuer; select state into cst from public.partners where id = cp;
    intra := lower(trim(coalesce(ist, ''))) = lower(trim(coalesce(cst, '')));
    d := jsonb_build_object('date', i.issued_on, 'order_id', i.order_id, 'supply_state', coalesce(cst, ist), 'taxable', i.taxable - i.discount, 'discount', i.discount,
      'cgst', case when intra then round(i.gst / 2, 2) else 0 end, 'sgst', case when intra then i.gst - round(i.gst / 2, 2) else 0 end, 'igst', case when intra then 0 else i.gst end,
      'total', i.total, 'paid', least(i.paid, i.total), 'balance', greatest(i.total - i.paid, 0), 'ref', i.order_id, 'due_on', i.due_on);
    select coalesce(jsonb_agg(jsonb_build_object('sku', l.sku, 'name', s.name, 'hsn', coalesce(s.hsn, '340130'), 'units', l.units, 'unit_price', l.unit_price, 'amount', l.amount, 'mrp', s.mrp) order by l.sku), '[]')
      into ls from public.dealer_invoice_lines l join public.skus s on s.sku = l.sku where l.invoice_id = i.id;
    if jsonb_array_length(ls) = 0 then   -- invoices issued before line detail was kept: use the order lines
      select coalesce(jsonb_agg(jsonb_build_object('sku', l.sku, 'name', s.name, 'hsn', coalesce(s.hsn, '340130'), 'units', l.units, 'unit_price', l.unit_price, 'amount', l.amount, 'mrp', s.mrp) order by l.sku), '[]')
        into ls from public.dealer_order_lines l join public.skus s on s.sku = l.sku where l.order_id = i.order_id;
    end if;
  elsif k = 'dchallan' then
    select * into dp from public.dealer_dispatches where id = doc_id;
    if dp.id is null then raise exception 'Document not found'; end if;
    issuer := dp.distributor_id; cp := dp.dealer_id; num := coalesce(nullif(dp.doc_no, ''), dp.id);
    d := jsonb_build_object('date', dp.dispatched_at::date, 'order_id', dp.order_id, 'vehicle', dp.vehicle, 'lr_no', dp.lr_no, 'transporter', dp.transporter, 'source_challan_no', dp.source_challan_no, 'own_challan_no', dp.doc_no, 'taxable', 0, 'discount', 0, 'gst', 0, 'total', 0);
    select coalesce(jsonb_agg(jsonb_build_object('sku', l.sku, 'name', s.name || case when l.batch_ref <> 'UNBATCHED' then ' (batch ' || l.batch_ref || ')' else '' end,
        'hsn', coalesce(s.hsn, '340130'), 'cartons', round(l.units::numeric / greatest(s.pack_size, 1), 2), 'units', l.units, 'unit_price', 0, 'amount', 0) order by l.sku, l.batch_ref), '[]')
      into ls from public.dealer_dispatch_lines l join public.skus s on s.sku = l.sku where l.dispatch_id = dp.id;
  else raise exception 'Unknown document'; end if;
  if me not in (issuer, cp) then raise exception 'Document not found'; end if;
  select to_jsonb(b) into br from public.issuer_branding b where owner_id = issuer;
  return jsonb_build_object('kind', k, 'company', '{}'::jsonb, 'partner', public._party_json(issuer), 'counterparty', public._party_json(cp),
    'doc', d || jsonb_build_object('number', num), 'lines', ls, 'credit_days', 0, 'partner_brand', coalesce(br, '{}'::jsonb), 'qc', 'null'::jsonb);
end $$;
revoke execute on function public.dealer_trade_doc(text, text) from public, anon;
grant execute on function public.dealer_trade_doc(text, text) to authenticated;
create or replace function public.attach_dealer_document(kind_ text, ref text, path text, fname text, number_ text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); dlr text;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor can attach these documents'; end if;
  if kind_ = 'invoice' then
    select dealer_id into dlr from public.dealer_invoices where id = ref and distributor_id = me;
  elsif kind_ = 'challan' then
    select dealer_id into dlr from public.dealer_dispatches where id = ref and distributor_id = me;
  else raise exception 'Unknown document type'; end if;
  if dlr is null then raise exception 'That % is not yours', kind_; end if;
  if path is null or path not like (me || '/' || dlr || '/%') then raise exception 'The file must be stored in your own dealer folder'; end if;
  if kind_ = 'invoice' then
    update public.dealer_invoices set file_path = path, file_name = left(fname, 200), doc_no = nullif(left(trim(number_), 60), '') where id = ref;
    perform public.notify_partner(dlr, 'Invoice document uploaded', 'Your distributor uploaded the invoice document' || coalesce(' ' || nullif(trim(number_), ''), '') || ' for ' || ref || '.', '/orders/');
  else
    update public.dealer_dispatches set file_path = path, file_name = left(fname, 200), doc_no = coalesce(nullif(left(trim(number_), 60), ''), doc_no) where id = ref;
    perform public.notify_partner(dlr, 'Dispatch challan uploaded', 'Your distributor uploaded the challan' || coalesce(' ' || nullif(trim(number_), ''), '') || ' for ' || ref || '.', '/orders/');
  end if;
end $$;
revoke execute on function public.attach_dealer_document(text, text, text, text, text) from public, anon;
grant execute on function public.attach_dealer_document(text, text, text, text, text) to authenticated;
