-- Dealer weekly stock update: once a week the dealer reports, per product, what he sold that week and what he still holds.
-- Visible to the dealer, to the distributor he is linked to, and to EarthLabs Super Admin / Sales (quantities only, no prices).
create table if not exists public.dealer_stock_reports (
  id bigint generated always as identity primary key,
  dealer_id text not null references public.partners(id),
  distributor_id text references public.partners(id),
  week_start date not null,
  sku text not null references public.skus(sku),
  sold_units int not null check (sold_units >= 0),
  on_hand_units int not null check (on_hand_units >= 0),
  submitted_at timestamptz not null default now(), submitted_by uuid default auth.uid(),
  unique (dealer_id, week_start, sku)
);
create index if not exists dealer_stock_reports_dealer_idx on public.dealer_stock_reports (dealer_id, week_start desc);
create index if not exists dealer_stock_reports_dist_idx on public.dealer_stock_reports (distributor_id, week_start desc);
alter table public.dealer_stock_reports enable row level security;
drop policy if exists dsr_read on public.dealer_stock_reports;
create policy dsr_read on public.dealer_stock_reports for select using (
  dealer_id = (select public.my_partner()) or distributor_id = (select public.my_partner()) or public.my_role() in ('super_admin', 'sales'));

create or replace function public.submit_dealer_stock_report(items jsonb, wk date default null) returns int
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); w date := coalesce(wk, date_trunc('week', current_date)::date); dist text; x record; n int := 0; tot_sold int := 0; tot_hand int := 0;
begin
  if public.my_role() <> 'dealer' or me is null then raise exception 'Only a dealer sends a stock update'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then raise exception 'Enter at least one product'; end if;
  if w > current_date or w < current_date - 60 then raise exception 'Choose a week within the last two months'; end if;
  w := date_trunc('week', w)::date;
  dist := public.relationship_at(me);
  for x in select * from jsonb_to_recordset(items) as t(sku text, sold int, on_hand int) loop
    if x.sku is null or not public.sku_visible_for(me, x.sku) then raise exception 'Product % is not available for you', x.sku; end if;
    if coalesce(x.sold, 0) < 0 or coalesce(x.on_hand, 0) < 0 then raise exception 'Quantities cannot be negative'; end if;
    insert into public.dealer_stock_reports(dealer_id, distributor_id, week_start, sku, sold_units, on_hand_units)
    values (me, dist, w, x.sku, coalesce(x.sold, 0), coalesce(x.on_hand, 0))
    on conflict (dealer_id, week_start, sku) do update set sold_units = excluded.sold_units, on_hand_units = excluded.on_hand_units, distributor_id = excluded.distributor_id, submitted_at = now(), submitted_by = auth.uid();
    n := n + 1; tot_sold := tot_sold + coalesce(x.sold, 0); tot_hand := tot_hand + coalesce(x.on_hand, 0);
  end loop;
  if dist is not null then
    perform public.notify_partner(dist, 'Weekly stock update from ' || me, me || ' reports ' || tot_sold || ' units sold and ' || tot_hand || ' in stock for the week of ' || to_char(w, 'DD Mon YYYY') || '.', '/distributor/');
  end if;
  return n;
end $$;
revoke execute on function public.submit_dealer_stock_report(jsonb, date) from public, anon;
grant execute on function public.submit_dealer_stock_report(jsonb, date) to authenticated;
