-- People read "Agreement", not "MOU". Rewrites only the wording of messages, e-mails and error texts inside the existing functions.
-- The stored status value 'MOU signed' is NOT changed (logic and old records depend on it); screens show it as "Agreement signed".
do $$
declare r record; d text; d2 text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and case when p.prokind = 'f' then pg_get_functiondef(p.oid) like '%MOU%' else false end loop
    d := pg_get_functiondef(r.oid); d2 := d;
    d2 := replace(d2, 'MOU signed - activation in progress - ', 'Agreement signed - activation in progress - ');
    d2 := replace(d2, 'your MOU (partnership agreement)', 'your Agreement');
    d2 := replace(d2, 'please sign your MOU', 'please sign your Agreement');
    d2 := replace(d2, 'Agreement (MOU e-sign)', 'Agreement (e-sign)');
    d2 := replace(d2, 'Your MOU is', 'Your Agreement is');
    d2 := replace(d2, 'signed MOU', 'signed Agreement');
    d2 := replace(d2, 'prepare the MOU', 'prepare the Agreement');
    d2 := replace(d2, 'Unknown MOU field', 'Unknown template field');
    if d2 <> d then execute d2; end if;
  end loop;
end $$;
