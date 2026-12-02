-- EPDMS 042: a distributor issues dealer invoices and dispatch challans in his own format, letterhead and branding.
-- He uploads his document (PDF or image) and its own number against the invoice / challan; the dealer can open it. EarthLabs staff cannot.
alter table public.dealer_invoices add column if not exists doc_no text, add column if not exists file_path text, add column if not exists file_name text;
alter table public.dealer_dispatches add column if not exists doc_no text, add column if not exists file_path text, add column if not exists file_name text;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id, name, public) values ('dealer-docs', 'dealer-docs', false) on conflict (id) do nothing;
    -- Path rule: <distributor id>/<dealer id>/<file>. The distributor and that dealer can read; only the distributor can write, and only for his own dealer.
    execute $p$create policy "distributor and dealer read dealer docs" on storage.objects for select to authenticated using (bucket_id = 'dealer-docs' and ((storage.foldername(name))[1] = public.my_partner() or (storage.foldername(name))[2] = public.my_partner()))$p$;
    execute $p$create policy "distributor uploads dealer docs" on storage.objects for insert to authenticated with check (bucket_id = 'dealer-docs' and public.my_role() = 'distributor' and (storage.foldername(name))[1] = public.my_partner() and public.relationship_at((storage.foldername(name))[2]) is not distinct from public.my_partner())$p$;
    execute $p$create policy "distributor replaces dealer docs" on storage.objects for update to authenticated using (bucket_id = 'dealer-docs' and public.my_role() = 'distributor' and (storage.foldername(name))[1] = public.my_partner())$p$;
  end if;
end $$;

-- Attach the distributor's own document (and his own number) to a dealer invoice or a dispatch challan he issued.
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
    update public.dealer_dispatches set file_path = path, file_name = left(fname, 200), doc_no = nullif(left(trim(number_), 60), '') where id = ref;
    perform public.notify_partner(dlr, 'Dispatch challan uploaded', 'Your distributor uploaded the challan' || coalesce(' ' || nullif(trim(number_), ''), '') || ' for ' || ref || '.', '/orders/');
  end if;
end $$;
revoke execute on function public.attach_dealer_document(text, text, text, text, text) from public, anon;
grant execute on function public.attach_dealer_document(text, text, text, text, text) to authenticated;
