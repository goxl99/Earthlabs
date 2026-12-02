-- Offers a distributor makes to his own dealers (separate from EarthLabs schemes).
create table if not exists public.distributor_offers (
  id bigint generated always as identity primary key,
  distributor_id text not null references public.partners(id),
  title text not null check (length(trim(title)) > 0),
  details text not null default '',
  valid_to date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.distributor_offers enable row level security;
revoke insert, update, delete, truncate on public.distributor_offers from anon, authenticated;
grant select on public.distributor_offers to authenticated;
drop policy if exists distributor_offers_read on public.distributor_offers;
create policy distributor_offers_read on public.distributor_offers for select using (
  distributor_id = (select public.my_partner())
  or (distributor_id = (select public.relationship_at((select public.my_partner()))) and active and (valid_to is null or valid_to >= current_date)));

create or replace function public.save_distributor_offer(oid bigint, ttl text, det text, until date, act boolean) returns bigint
language plpgsql security definer set search_path = public as $$
declare me text := public.my_partner(); r bigint;
begin
  if public.my_role() <> 'distributor' then raise exception 'Only a distributor makes dealer offers'; end if;
  if oid is null then
    insert into public.distributor_offers(distributor_id, title, details, valid_to, active) values (me, ttl, coalesce(det, ''), until, coalesce(act, true)) returning id into r;
  else
    update public.distributor_offers set title = ttl, details = coalesce(det, ''), valid_to = until, active = coalesce(act, true) where id = oid and distributor_id = me returning id into r;
    if r is null then raise exception 'That offer is not yours'; end if;
  end if;
  return r;
end $$;
revoke execute on function public.save_distributor_offer(bigint, text, text, date, boolean) from public, anon;
grant execute on function public.save_distributor_offer(bigint, text, text, date, boolean) to authenticated;
