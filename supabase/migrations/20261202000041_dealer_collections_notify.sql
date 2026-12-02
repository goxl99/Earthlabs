-- EPDMS 041: collections between a distributor and his dealers. EarthLabs is not involved.
-- The dealer is told when an invoice is issued and when a payment is recorded; the distributor can send a payment reminder.
create or replace function public.dealer_invoice_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_partner(new.dealer_id, 'Invoice ' || new.id || ' issued', 'Your distributor issued invoice ' || new.id || ' for order ' || new.order_id || ' (total Rs ' || new.total || '). Pay your distributor as agreed with them.', '/orders/');
  return new;
end $$;
revoke execute on function public.dealer_invoice_notify() from public, anon, authenticated;
drop trigger if exists dealer_invoice_notify_trg on public.dealer_invoices;
create trigger dealer_invoice_notify_trg after insert on public.dealer_invoices for each row execute function public.dealer_invoice_notify();

create or replace function public.dealer_payment_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('payment', 'advance') then
    perform public.notify_partner(new.dealer_id, 'Payment recorded', 'Your distributor recorded a payment of Rs ' || new.credit || coalesce(' (ref ' || new.utr || ')', '') || '.', '/orders/');
  end if;
  return new;
end $$;
revoke execute on function public.dealer_payment_notify() from public, anon, authenticated;
drop trigger if exists dealer_payment_notify_trg on public.dealer_ledger;
create trigger dealer_payment_notify_trg after insert on public.dealer_ledger for each row execute function public.dealer_payment_notify();

-- Reminder for one unpaid invoice, or for every unpaid invoice of the dealer when inv_id is null. Returns how many invoices were reminded.
create or replace function public.remind_dealer_payment(dealer text, inv_id text default null, note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); r record; n int := 0;
begin
  if public.my_role() <> 'distributor' or public.relationship_at(dealer) is distinct from me then raise exception 'That dealer is not assigned to you'; end if;
  for r in select id, total - paid as due from public.dealer_invoices
           where dealer_id = dealer and distributor_id = me and status in ('Unpaid', 'Part paid') and (inv_id is null or id = inv_id) order by issued_on loop
    perform public.notify_partner(dealer, 'Payment reminder: invoice ' || r.id, 'Rs ' || r.due || ' is pending on invoice ' || r.id || '.' || coalesce(' ' || nullif(trim(note), ''), ''), '/orders/');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing is pending for that dealer'; end if;
  return n;
end $$;
revoke execute on function public.remind_dealer_payment(text, text, text) from public, anon;
grant execute on function public.remind_dealer_payment(text, text, text) to authenticated;
