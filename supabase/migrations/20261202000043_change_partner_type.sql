-- EPDMS 043: correct a partner's type (Dealer <-> Distributor) without changing the permanent Partner ID.
-- The agreement wording and the certificate follow the partner's type, so after the change the partner gets a fresh agreement of the right kind
-- (the old signed agreement stays on file as history) and the certificate reads the new type.
create or replace function public._change_partner_type(pid text, new_type text, why text) returns text
language plpgsql security definer set search_path = public as $$
declare c public.partners; nr public.app_role;
begin
  select * into c from public.partners where id = pid for update;
  if c.id is null then raise exception 'Partner not found'; end if;
  if new_type not in ('DLR', 'DST') then raise exception 'Only Dealer and Distributor can be switched here'; end if;
  if c.type_code not in ('DLR', 'DST') then raise exception 'This partner is a % and cannot be switched here', c.type_code; end if;
  if c.type_code = new_type then return 'unchanged'; end if;
  if new_type = 'DLR' and exists (select 1 from public.partners where parent_id = pid) then raise exception 'This distributor still has dealers linked. Move them to another distributor first'; end if;
  if new_type = 'DST' then
    if c.parent_id is not null then
      update public.partner_relationships set ended_on = current_date, reason = coalesce(reason, 'Became a distributor') where partner_id = pid and kind = 'primary' and ended_on is null;
      update public.partners set parent_id = null where id = pid;
    end if;
  end if;
  update public.partners set type_code = new_type where id = pid;
  nr := case when new_type = 'DST' then 'distributor'::public.app_role else 'dealer'::public.app_role end;
  update public.profiles set role = nr where partner_id = pid and role in ('dealer', 'distributor');
  insert into public.audit_log(actor, actor_role, action, table_name, row_key, old_row, new_row)
  values (auth.uid(), public.my_role(), 'change_partner_type', 'partners', pid, jsonb_build_object('type_code', c.type_code), jsonb_build_object('type_code', new_type, 'reason', why));
  -- A new agreement of the right kind, to be signed. The earlier signed agreement stays as history.
  if not exists (select 1 from public.agreements where partner_id = pid and status in ('Draft', 'Sent')) then
    insert into public.agreements(partner_id) values (pid);
  end if;
  perform public.notify_partner(pid, 'Your partner type is now ' || (select name from public.partner_types where code = new_type),
    'EarthLabs updated your partner type. Your Partner ID stays ' || pid || '. A new ' || case when new_type = 'DST' then 'Distributor' else 'Dealer' end || ' Agreement will be sent for signing, and your certificate shows the new type.', '/agreements/');
  return 'changed';
end $$;
revoke execute on function public._change_partner_type(text, text, text) from public, anon, authenticated;

create or replace function public.change_partner_type(pid text, new_type text, why text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super() then raise exception 'Only Super Admin can change a partner type'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'A reason is required'; end if;
  return public._change_partner_type(pid, new_type, trim(why));
end $$;
revoke execute on function public.change_partner_type(text, text, text) from public, anon;
grant execute on function public.change_partner_type(text, text, text) to authenticated;

-- One-off correction: ELP-DLR-0007 applied as, and is, a distributor.
select public._change_partner_type('ELP-DLR-0007', 'DST', 'Registered as a distributor; was created as a dealer in error')
 where exists (select 1 from public.partners where id = 'ELP-DLR-0007' and type_code = 'DLR');
