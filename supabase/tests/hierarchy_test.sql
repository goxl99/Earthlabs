\set ON_ERROR_STOP on
-- Territory hierarchy creator (migration 038). Runs after hybrid_test.
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), false); end $$;
create or replace function pg_temp.fails(q text, pat text) returns void language plpgsql as $$
begin execute q; raise exception 'EXPECTED_FAILURE_DID_NOT_HAPPEN: %', q;
exception when others then
  if sqlerrm like 'EXPECTED_FAILURE_DID_NOT_HAPPEN%' then raise; end if;
  if sqlerrm !~* pat then raise exception 'Wrong error for [%]: got [%], wanted [%]', q, sqlerrm, pat; end if;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select save_territory_hierarchy('Jharkhand', '{"masters":[{"name":"Jharkhand Master 1","circles":[{"name":"Ranchi Circle","clusters":[{"name":"Ranchi cluster","districts":["Ranchi","Khunti"]},{"name":"Bokaro cluster","districts":["Bokaro"]}]}]}],"loose_clusters":[{"name":"Spare","districts":["Dumka"]}]}') as r \gset
do $$ begin
  assert (select count(*) from territory_nodes where state='Jharkhand')=5, 'one master, one circle, three clusters';
  assert (select count(*) from territory_districts where state='Jharkhand')=4, 'four districts placed';
  assert (select parent_id from territory_nodes where name='Spare') is null, 'a loose cluster has no parent';
end $$;
-- saving again replaces the whole state
select save_territory_hierarchy('Jharkhand', '{"masters":[{"name":"North","circles":[{"name":"Circle1","clusters":[{"name":"Clus1","districts":["Ranchi"]}]}]}]}');
do $$ begin assert (select count(*) from territory_nodes where state='Jharkhand')=3 and (select count(*) from territory_districts where state='Jharkhand')=1, 'replaced, not appended'; end $$;
select pg_temp.fails($q$select save_territory_hierarchy('Gujarat','{"masters":[]}')$q$, 'built in');
select pg_temp.fails($q$select save_territory_hierarchy('Bihar','{"masters":[{"name":"Aa","circles":[{"name":"Bb","clusters":[{"name":"Cc","districts":["Patna"]},{"name":"Dd","districts":["Patna"]}]}]}]}')$q$, 'share a name|two clusters');
do $$ begin assert (select count(*) from territory_nodes where state='Bihar')=0, 'a failed save leaves nothing behind'; end $$;
-- a cluster cannot hang off a master circle directly
reset role;
select pg_temp.fails($q$insert into territory_nodes(state, level, name, parent_id) select 'Jharkhand','cluster','Bad',id from territory_nodes where level='master' and state='Jharkhand'$q$, 'sits inside');
-- sales may save; a dealer may read but not save
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select save_territory_hierarchy('Odisha', '{"masters":[{"name":"Odisha Master","circles":[]}]}');
select pg_temp.as_user('00000000-0000-0000-0000-000000000003'); set role authenticated;
select pg_temp.fails($q$select save_territory_hierarchy('Odisha','{"masters":[]}')$q$, 'Only Super Admin or Sales');
do $$ begin assert (select count(*) from territory_nodes where state='Odisha')=1, 'any signed-in user can read the hierarchy'; end $$;
select pg_temp.fails($q$insert into territory_nodes(state, level, name) values ('Odisha','master','Direct')$q$, 'permission denied');
reset role;
\echo TERRITORY HIERARCHY DB TESTS PASSED
