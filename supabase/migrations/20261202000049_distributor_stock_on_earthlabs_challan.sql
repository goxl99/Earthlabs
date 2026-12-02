-- A distributor's stock grows as soon as EarthLabs dispatches his order on a challan (not only when the whole order is marked Delivered).
-- Each challan line adds units under its batch, labelled with the EarthLabs challan number. The old "on Delivered" credit is skipped for orders already received this way.
drop index if exists public.dist_stock_one_receipt;
create unique index if not exists dist_stock_one_receipt on public.distributor_stock_moves (distributor_id, order_id, sku, batch_ref, note) where reason = 'receipt';

create or replace function public._credit_distributor_challan_line(dc text, sku_ text, units_ int, codes text) returns void
language plpgsql security definer set search_path = public as $$
declare o public.orders; b text;
begin
  select ord.* into o from public.orders ord where ord.id = (select order_id from public.batch_challans where dc_no = dc);
  if o.id is null or units_ is null or units_ <= 0 then return; end if;
  if not exists (select 1 from public.partners where id = o.partner_id and type_code <> 'DLR') then return; end if;
  if exists (select 1 from public.distributor_stock_moves where distributor_id = o.partner_id and order_id = o.id and reason = 'receipt' and note like 'Received from EarthLabs order%') then return; end if;
  b := coalesce(nullif(trim(codes), ''), 'UNBATCHED');
  begin
    insert into public.distributor_stock_moves(distributor_id, sku, batch_ref, delta, reason, order_id, note)
    values (o.partner_id, sku_, b, units_, 'receipt', o.id, 'Received on EarthLabs challan ' || dc);
  exception when unique_violation then return;
  end;
  insert into public.distributor_stock(distributor_id, sku, batch_ref, on_hand) values (o.partner_id, sku_, b, units_)
  on conflict (distributor_id, sku, batch_ref) do update set on_hand = public.distributor_stock.on_hand + excluded.on_hand;
end $$;
revoke execute on function public._credit_distributor_challan_line(text, text, int, text) from public, anon, authenticated;

create or replace function public.distributor_receive_on_challan() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public._credit_distributor_challan_line(new.dc_no, new.sku, new.units::int, new.batch_codes);
  return new;
end $$;

create or replace function public.distributor_receive_on_delivery() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; b text;
begin
  if new.status = 'Delivered' and old.status is distinct from 'Delivered' and exists (select 1 from public.partners where id = new.partner_id and type_code <> 'DLR')
     and not exists (select 1 from public.distributor_stock_moves where distributor_id = new.partner_id and order_id = new.id and reason = 'receipt') then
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

-- The challan lines table belongs to the Batch integration: hook it only where it exists, and credit challans already processed.
do $$ begin
  if to_regclass('public.batch_challan_lines') is not null and to_regclass('public.batch_challans') is not null then
    execute 'drop trigger if exists batch_challan_lines_receive_t on public.batch_challan_lines';
    execute 'create trigger batch_challan_lines_receive_t after insert on public.batch_challan_lines for each row execute function public.distributor_receive_on_challan()';
    perform public._credit_distributor_challan_line(x.dc_no, x.sku, x.units::int, x.batch_codes)
      from public.batch_challan_lines x join public.batch_challans c on c.dc_no = x.dc_no where c.status = 'done';
  end if;
end $$;
revoke execute on function public.distributor_receive_on_challan() from public, anon, authenticated;
revoke execute on function public.distributor_receive_on_delivery() from public, anon, authenticated;
