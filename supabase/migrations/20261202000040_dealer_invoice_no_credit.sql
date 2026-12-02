-- EPDMS 040: credit, payment terms and collections between a distributor and his dealers are their own business.
-- EarthLabs does not enforce or track them. The distributor issues the dealer invoice when he dispatches; it is not blocked by any credit limit.
create or replace function public.issue_dealer_invoice(oid text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); o public.dealer_orders; inv text;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor issues dealer invoices'; end if;
  select * into o from public.dealer_orders where id = oid;
  if o.id is null or o.distributor_id <> me then raise exception 'That order is not yours to fulfil'; end if;
  if o.status in ('Submitted', 'Rejected', 'Cancelled') then raise exception 'Accept the order before invoicing it (status: %)', o.status; end if;
  if exists (select 1 from public.dealer_invoices where distributor_id = me and order_id = oid) then raise exception 'This order already has a dealer invoice'; end if;
  inv := 'DI/' || right(me, 5) || '/' || lpad(nextval('public.dealer_invoice_seq')::text, 6, '0');
  insert into public.dealer_invoices(id, distributor_id, dealer_id, order_id, due_on, taxable, gst, discount, total)
  values (inv, me, o.dealer_id, oid, current_date, o.taxable, o.gst, o.discount, o.total);
  insert into public.dealer_ledger(distributor_id, dealer_id, kind, ref, invoice_id, debit, narration) values (me, o.dealer_id, 'invoice', inv, inv, o.total, 'Invoice for order ' || oid);
  return inv;
end $$;
revoke execute on function public.issue_dealer_invoice(text) from public, anon;
grant execute on function public.issue_dealer_invoice(text) to authenticated;
