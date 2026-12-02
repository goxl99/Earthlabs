-- EPDMS 038: territory and hierarchy creator for states outside Gujarat.
-- Gujarat's hierarchy ships with the map. Any other state is designed here: master circle > circle > cluster > districts.
-- Everyone signed in can read it; only Super Admin and Sales can change it, and always one whole state at a time through save_territory_hierarchy().
create table if not exists public.territory_nodes (
  id uuid primary key default gen_random_uuid(),
  state text not null check (length(btrim(state)) between 2 and 60),
  level text not null check (level in ('master', 'circle', 'cluster')),
  name text not null check (length(btrim(name)) between 2 and 80),
  parent_id uuid references public.territory_nodes(id) on delete cascade,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (state, level, name)
);
create table if not exists public.territory_districts (
  state text not null,
  district text not null check (length(btrim(district)) between 2 and 80),
  cluster_id uuid not null references public.territory_nodes(id) on delete cascade,
  primary key (state, district)
);
create index if not exists territory_nodes_state_idx on public.territory_nodes (state, level);
create index if not exists territory_districts_cluster_idx on public.territory_districts (cluster_id);
alter table public.territory_nodes enable row level security;
alter table public.territory_districts enable row level security;
revoke all on public.territory_nodes, public.territory_districts from anon, authenticated;
grant select on public.territory_nodes, public.territory_districts to authenticated;
drop policy if exists territory_nodes_read on public.territory_nodes;
create policy territory_nodes_read on public.territory_nodes for select to authenticated using (true);
drop policy if exists territory_districts_read on public.territory_districts;
create policy territory_districts_read on public.territory_districts for select to authenticated using (true);

create or replace function public.territory_nodes_check() returns trigger language plpgsql as $$
declare p public.territory_nodes;
begin
  if new.level = 'master' and new.parent_id is not null then raise exception 'A master circle has no parent'; end if;
  if new.level <> 'master' and new.parent_id is not null then
    select * into p from public.territory_nodes where id = new.parent_id;
    if p.id is null or p.state <> new.state then raise exception 'The parent must be in the same state'; end if;
    if (new.level = 'circle' and p.level <> 'master') or (new.level = 'cluster' and p.level <> 'circle') then
      raise exception 'A % sits inside a %', new.level, case new.level when 'circle' then 'master circle' else 'circle' end;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.territory_nodes_check() from public, anon, authenticated;
drop trigger if exists territory_nodes_check on public.territory_nodes;
create trigger territory_nodes_check before insert or update on public.territory_nodes for each row execute function public.territory_nodes_check();

-- Replaces the whole hierarchy of one state. Shape:
-- {"masters":[{"name":"..","circles":[{"name":"..","clusters":[{"name":"..","districts":["..",".."]}]}]}]}
-- A circle or cluster may be left outside its parent by sending it in "loose_circles" / "loose_clusters" (work in progress).
create or replace function public.save_territory_hierarchy(st text, tree jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m jsonb; c jsonb; k jsonb; d text; mid uuid; cid uuid; kid uuid; nm int := 0; nc int := 0; nk int := 0; nd int := 0;
begin
  if not coalesce(public.my_role() in ('super_admin', 'sales'), false) then raise exception 'Only Super Admin or Sales can change the territory hierarchy'; end if;
  st := btrim(coalesce(st, ''));
  if length(st) < 2 then raise exception 'Choose a state'; end if;
  if lower(st) = 'gujarat' then raise exception 'Gujarat''s hierarchy is built in and cannot be replaced here'; end if;
  if jsonb_typeof(tree) is distinct from 'object' then raise exception 'Nothing to save'; end if;
  delete from public.territory_nodes where state = st;
  for m in select * from jsonb_array_elements(coalesce(tree->'masters', '[]')) loop
    insert into public.territory_nodes(state, level, name) values (st, 'master', btrim(m->>'name')) returning id into mid; nm := nm + 1;
    for c in select * from jsonb_array_elements(coalesce(m->'circles', '[]')) loop
      insert into public.territory_nodes(state, level, name, parent_id) values (st, 'circle', btrim(c->>'name'), mid) returning id into cid; nc := nc + 1;
      for k in select * from jsonb_array_elements(coalesce(c->'clusters', '[]')) loop
        insert into public.territory_nodes(state, level, name, parent_id) values (st, 'cluster', btrim(k->>'name'), cid) returning id into kid; nk := nk + 1;
        for d in select jsonb_array_elements_text(coalesce(k->'districts', '[]')) loop
          insert into public.territory_districts(state, district, cluster_id) values (st, btrim(d), kid); nd := nd + 1;
        end loop;
      end loop;
    end loop;
  end loop;
  for c in select * from jsonb_array_elements(coalesce(tree->'loose_circles', '[]')) loop
    insert into public.territory_nodes(state, level, name) values (st, 'circle', btrim(c->>'name')) returning id into cid; nc := nc + 1;
    for k in select * from jsonb_array_elements(coalesce(c->'clusters', '[]')) loop
      insert into public.territory_nodes(state, level, name, parent_id) values (st, 'cluster', btrim(k->>'name'), cid) returning id into kid; nk := nk + 1;
      for d in select jsonb_array_elements_text(coalesce(k->'districts', '[]')) loop
        insert into public.territory_districts(state, district, cluster_id) values (st, btrim(d), kid); nd := nd + 1;
      end loop;
    end loop;
  end loop;
  for k in select * from jsonb_array_elements(coalesce(tree->'loose_clusters', '[]')) loop
    insert into public.territory_nodes(state, level, name) values (st, 'cluster', btrim(k->>'name')) returning id into kid; nk := nk + 1;
    for d in select jsonb_array_elements_text(coalesce(k->'districts', '[]')) loop
      insert into public.territory_districts(state, district, cluster_id) values (st, btrim(d), kid); nd := nd + 1;
    end loop;
  end loop;
  return jsonb_build_object('masters', nm, 'circles', nc, 'clusters', nk, 'districts', nd);
exception when unique_violation then raise exception 'Two items share a name, or a district sits in two clusters. Names must be different within a level.';
end $$;
revoke all on function public.save_territory_hierarchy(text, jsonb) from public, anon;
grant execute on function public.save_territory_hierarchy(text, jsonb) to authenticated;
