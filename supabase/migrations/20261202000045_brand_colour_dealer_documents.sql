-- Brand colour for every issuer, and printable documents for the dealer-distributor leg:
--   dpo       purchase order a dealer sends to his distributor (dealer's logo and colour)
--   dinvoice  tax invoice a distributor issues to a dealer (distributor's logo, colour and bank)
--   dchallan  delivery challan a distributor issues to a dealer
-- These documents are private to the two parties; EarthLabs staff do not read them.

alter table public.issuer_branding add column if not exists color text;
alter table public.issuer_branding drop constraint if exists issuer_branding_color_chk;
alter table public.issuer_branding add constraint issuer_branding_color_chk check (color is null or color ~ '^#[0-9A-Fa-f]{6}$');

create or replace function public.set_branding(oid text, b jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if oid = 'COMPANY' then if public.my_role() <> 'super_admin' then raise exception 'Not allowed'; end if; k := 'company';
  elsif exists (select 1 from public.partners where id = oid) then
    if not (public.my_role() = 'super_admin' or oid = public.my_partner()) then raise exception 'Not allowed'; end if; k := 'partner';
  elsif exists (select 1 from public.vendors where id = oid) then
    if not (public.my_role() = 'super_admin' or oid = public.my_vendor()) then raise exception 'Not allowed'; end if; k := 'vendor';
  else raise exception 'Unknown owner'; end if;
  if nullif(b->>'color', '') is not null and (b->>'color') !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Brand colour must look like #1D5C5A'; end if;
  insert into public.issuer_branding(owner_id, kind, legal_name, address, state, state_code, gstin, pan, email, logo, bank, color)
  values (oid, k, b->>'legal_name', b->>'address', b->>'state', b->>'state_code', b->>'gstin', b->>'pan', b->>'email', nullif(b->>'logo',''), coalesce(b->'bank','{}'::jsonb), nullif(b->>'color', ''))
  on conflict (owner_id) do update set legal_name = excluded.legal_name, address = excluded.address, state = excluded.state, state_code = excluded.state_code,
    gstin = excluded.gstin, pan = excluded.pan, email = excluded.email, logo = coalesce(excluded.logo, public.issuer_branding.logo), bank = excluded.bank,
    color = case when b ? 'color' then excluded.color else public.issuer_branding.color end, updated_at = now();
end $$;

create or replace function public._party_json(pid text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'type', p.type_code, 'name', p.name, 'contact', p.contact_name, 'phone', p.phone, 'email', p.email, 'gstin', p.gstin, 'address', p.address, 'state', p.state, 'district', p.district)
  from public.partners p where p.id = pid
$$;
revoke execute on function public._party_json(text) from public, anon, authenticated;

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
    d := jsonb_build_object('date', dp.dispatched_at::date, 'order_id', dp.order_id, 'vehicle', dp.vehicle, 'lr_no', dp.lr_no, 'transporter', dp.transporter, 'taxable', 0, 'discount', 0, 'gst', 0, 'total', 0);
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
