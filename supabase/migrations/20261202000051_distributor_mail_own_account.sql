-- A distributor's messages to his own dealers are never e-mailed from EarthLabs. The dealer still gets the in-app notification (bell);
-- the distributor sends any e-mail himself, from his own mail account (the portal opens a ready-written message in his mail app).
create or replace function public.notify_partner(pid text, ttl text, msg text, lnk text) returns void
language plpgsql security definer set search_path = public as $$
declare mail text; ph text; wa jsonb; by_distributor boolean := false;
begin
  insert into public.notifications(user_id,title,body,link) select id, ttl, msg, lnk from public.profiles where partner_id = pid and active;
  begin
    by_distributor := public.my_role() = 'distributor' and public.my_partner() is not null and public.relationship_at(pid) is not distinct from public.my_partner();
  exception when others then by_distributor := false;
  end;
  if by_distributor then return; end if;   -- no EarthLabs e-mail or WhatsApp on a distributor's behalf
  select email, regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g') into mail, ph from public.partners where id = pid;
  if mail is not null then insert into public.email_outbox(to_email,subject,body) values (mail, ttl, msg); end if;
  select value into wa from public.settings where key = 'whatsapp';
  if coalesce((wa->>'enabled')::boolean, false) and ph is not null then
    if length(ph) = 10 then ph := '91' || ph; end if;
    if ph ~ '^[0-9]{11,15}$' then insert into public.whatsapp_outbox(to_phone, body) values (ph, left(ttl || ': ' || msg, 900)); end if;
  end if;
end $$;
revoke execute on function public.notify_partner(text,text,text,text) from public, anon, authenticated;

-- Contact details of the distributor's own dealers, so he can write to them from his own mail account or phone.
create or replace function public.my_dealer_contacts() returns table (id text, name text, contact_name text, email text, phone text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.contact_name, p.email, p.phone from public.partners p
  where public.my_role() = 'distributor' and public.relationship_at(p.id) is not distinct from public.my_partner() and p.type_code = 'DLR';
$$;
revoke execute on function public.my_dealer_contacts() from public, anon;
grant execute on function public.my_dealer_contacts() to authenticated;
