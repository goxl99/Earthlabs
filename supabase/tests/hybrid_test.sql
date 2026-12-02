\set ON_ERROR_STOP on
-- Hybrid distribution model: 14 end-to-end scenario tests (migrations 035 and 036). Runs after build15.
-- Users used here: ...01 Super Admin, ...02 Sales (no territory), ...05 Accounts, ...06 Warehouse (all from rls_test.sql).
-- New fixtures: distributor ELP-DST-0090 (user ...c1), dealer ELP-DLR-0091 routed through it (user ...c2), direct dealer ELP-DLR-0092 (user ...c3), an ASM (user ...c4).
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), false); end $$;
create or replace function pg_temp.fails(q text, pat text) returns void language plpgsql as $$
begin execute q; raise exception 'EXPECTED_FAILURE_DID_NOT_HAPPEN: %', q;
exception when others then
  if sqlerrm like 'EXPECTED_FAILURE_DID_NOT_HAPPEN%' then raise; end if;
  if sqlerrm !~* pat then raise exception 'Wrong error for [%]: got [%], wanted [%]', q, sqlerrm, pat; end if;
end $$;
reset role;

insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000c1', 'dst90@x', '{}'), ('00000000-0000-0000-0000-0000000000c2', 'dlr91@x', '{}'),
 ('00000000-0000-0000-0000-0000000000c3', 'dlr92@x', '{}'), ('00000000-0000-0000-0000-0000000000c4', 'asm@x', '{}');
insert into partners(id, type_code, name, state, district, status, phone) values
 ('ELP-DST-0090', 'DST', 'Rajkot Distributor', 'Gujarat', 'Rajkot', 'Active', '9800000090'),
 ('ELP-DLR-0091', 'DLR', 'Rajkot Dealer Via Distributor', 'Gujarat', 'Rajkot', 'Active', '9800000091'),
 ('ELP-DLR-0092', 'DLR', 'Morbi Direct Dealer', 'Gujarat', 'Morbi', 'Active', '9800000092');
update profiles set role = 'distributor', active = true, partner_id = 'ELP-DST-0090' where id = '00000000-0000-0000-0000-0000000000c1';
update profiles set role = 'dealer', active = true, partner_id = 'ELP-DLR-0091' where id = '00000000-0000-0000-0000-0000000000c2';
update profiles set role = 'dealer', active = true, partner_id = 'ELP-DLR-0092' where id = '00000000-0000-0000-0000-0000000000c3';
update profiles set role = 'sales', active = true where id = '00000000-0000-0000-0000-0000000000c4';
insert into agreements(partner_id, status, signed_path, signed_at) values ('ELP-DST-0090', 'Signed', 'ELP-DST-0090/mou.pdf', now()), ('ELP-DLR-0092', 'Signed', 'ELP-DLR-0092/mou.pdf', now());

-- ===== 1. Referral: a distributor refers a dealer; duplicates of partners, applications and earlier referrals are refused =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
do $$ declare r jsonb; begin
  r := refer_dealer('New Referral Traders', 'Ramesh', '9811111111', 'r@r.com', 'Gujarat', 'Rajkot', null);
  assert r ->> 'referral_code' = 'ELP-DST-0090', 'referral carries the distributor''s permanent partner id';
end $$;
do $$ declare a jsonb; b jsonb; begin
  a := refer_dealer('New Referral Traders', 'Ramesh', '9811111111', 'r@r.com', 'Gujarat', 'Rajkot', null);
  b := refer_dealer('New Referral Traders', 'Ramesh', '98111 11111', null, 'Gujarat', 'Rajkot', null);
  assert a ->> 'link' = b ->> 'link' and a ->> 'link' like '%&inv=%', 'asking again returns the same link, which carries the invitation token';
  assert (select count(*) from dealer_referrals where right(regexp_replace(phone, '\D', '', 'g'), 10) = '9811111111') = 1, 'no duplicate referral row';
  b := reissue_referral((a ->> 'referral_id')::bigint);
  assert b ->> 'token' <> a ->> 'token', 'a re-issued link has a new token';
  assert (select count(*) from referral_invite(a ->> 'token')) = 0, 'the old link stops working';
  assert (select business_name from referral_invite(b ->> 'token')) = 'New Referral Traders', 'the new link opens the dealer''s basic details';
  assert (select email from referral_invite(b ->> 'token')) = 'r@r.com', 'e-mail comes through';
end $$;
select pg_temp.fails($q$select refer_dealer('Existing', 'X', '9800000092', null, 'Gujarat', 'Morbi', null)$q$, 'already a registered');
reset role;

-- ===== 2. Effective-dated relationship: reassignment keeps the whole history =====
insert into partners(id, type_code, name, state, district, status) values ('ELP-DST-0091', 'DST', 'Second Distributor', 'Gujarat', 'Rajkot', 'Active');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select set_partner_parent('ELP-DLR-0091', 'ELP-DST-0090', 'Onboarded through distributor');
select set_partner_parent('ELP-DLR-0091', 'ELP-DST-0091', 'Distributor change');
select set_partner_parent('ELP-DLR-0091', 'ELP-DST-0090', 'Back to the first distributor');
reset role;
do $$ begin
  assert (select count(*) from partner_relationships where partner_id = 'ELP-DLR-0091') = 3, 'every assignment is kept as its own row';
  assert (select count(*) from partner_relationships where partner_id = 'ELP-DLR-0091' and ended_on is null) = 1, 'only one relationship is current';
  assert public.relationship_at('ELP-DLR-0091') = 'ELP-DST-0090', 'the current distributor is the latest one';
  assert (select original_referrer_id from partners where id = 'ELP-DLR-0091') = 'ELP-DST-0090', 'the original referrer never changes';
  assert (select id from partners where id = 'ELP-DLR-0091') = 'ELP-DLR-0091', 'the partner id is permanent';
end $$;

-- ===== 3. A distributor has operational authority only: it cannot link partners, approve applications, or change partner ids =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select pg_temp.fails($q$select set_partner_parent('ELP-DLR-0092', 'ELP-DST-0090', 'sneaky')$q$, 'Only EarthLabs');
select pg_temp.fails($q$select approve_application((select id from applications limit 1))$q$, 'Only|not allowed|Super Admin|permission denied');
do $$ begin begin update partners set id = 'ELP-DLR-9999' where id = 'ELP-DLR-0091'; exception when others then null; end;
  assert exists (select 1 from partners where id = 'ELP-DLR-0091') or not exists (select 1 from partners where id = 'ELP-DLR-9999'), 'a distributor cannot change a partner id'; end $$;
select pg_temp.fails($q$select reassign_all_partners('ELP-DST-0090', 'ELP-DST-0091', 'takeover')$q$, 'Super Admin|Only');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select reassign_all_partners('ELP-DST-0091', 'ELP-DST-0090', 'Test: nothing to move is fine');
reset role;

-- ===== 4. Routing: a dealer under a distributor orders from the distributor, never directly from EarthLabs; a direct dealer is unchanged =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2'); set role authenticated;
select pg_temp.fails($q$select place_order('[{"sku":"S1","cartons":1}]')$q$, 'distributor');
select place_dealer_order('[{"sku":"S1","cartons":5}]') as dord \gset
reset role;
select set_config('t.dord', :'dord', false);
do $$ begin
  assert (select distributor_id from dealer_orders where id = current_setting('t.dord')) = 'ELP-DST-0090', 'the order is attributed to the distributor';
  assert (select units from dealer_order_lines where order_id = current_setting('t.dord') and sku = 'S1') = 120, 'five cartons of 24 are 120 units';
  assert not exists (select 1 from orders where partner_id = 'ELP-DLR-0091'), 'no EarthLabs order exists for a routed dealer';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3'); set role authenticated;
select pg_temp.fails($q$select place_dealer_order('[{"sku":"S1","cartons":1}]')$q$, 'No distributor');
select place_order('[{"sku":"S1","cartons":5}]') as direct1 \gset
reset role;
select set_config('t.direct1', :'direct1', false);
do $$ begin assert exists (select 1 from orders where id = current_setting('t.direct1') and partner_id = 'ELP-DLR-0092'), 'a direct dealer still orders from EarthLabs'; end $$;

-- ===== 5. Distributor stock fills from EarthLabs deliveries (batch-wise), and only once =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select place_order('[{"sku":"S1","cartons":20}]') as dstord \gset
reset role;
select set_config('t.dstord', :'dstord', false);
insert into dispatch_notes(order_id, vehicle, lr_no, batch_ref) values (:'dstord', 'GJ03 XX 1', 'LR-H1', 'BATCH-H1');
alter table orders disable trigger orders_guard_t; alter table orders disable trigger orders_payment_gate_t;   -- fixture only: jump the approval and payment steps that other tests cover
update orders set status = 'Delivered' where id = :'dstord';
do $$ begin
  assert (select on_hand from distributor_stock where distributor_id = 'ELP-DST-0090' and sku = 'S1' and batch_ref = 'BATCH-H1') = 480, 'twenty cartons (480 units) land in the distributor''s batch stock';
  assert exists (select 1 from distributor_stock_moves where distributor_id = 'ELP-DST-0090' and order_id = current_setting('t.dstord') and reason = 'receipt'), 'the receipt is in the stock ledger';
end $$;
update orders set status = 'Dispatched' where id = :'dstord';
update orders set status = 'Delivered' where id = :'dstord';
alter table orders enable trigger orders_guard_t; alter table orders enable trigger orders_payment_gate_t;
do $$ begin assert (select on_hand from distributor_stock where distributor_id = 'ELP-DST-0090' and sku = 'S1' and batch_ref = 'BATCH-H1') = 480, 'a repeated Delivered status does not receive the stock twice'; end $$;

-- ===== 6. Partial dispatch: challans, pending units, and no over-dispatch =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select dealer_order_action(:'dord', 'accept');
select dispatch_dealer_order(:'dord', '[{"sku":"S1","units":70,"batch_ref":"BATCH-H1"}]', 'GJ03 AA 1', 'Own van', 'Ravi', 'LR-A') as ch1 \gset
do $$ begin
  assert (select status from dealer_orders where id = current_setting('t.dord')) = 'Partly Delivered', 'a partial challan leaves the order partly delivered';
  assert (select dispatched_units from dealer_order_lines where order_id = current_setting('t.dord') and sku = 'S1') = 70, '70 of 120 units are dispatched';
  assert (select on_hand from distributor_stock where distributor_id = 'ELP-DST-0090' and sku = 'S1' and batch_ref = 'BATCH-H1') = 410, 'stock reduces by what was dispatched';
end $$;
select pg_temp.fails(format($q$select dispatch_dealer_order(%L, '[{"sku":"S1","units":51,"batch_ref":"BATCH-H1"}]', 'v', 't', 'd', 'l')$q$, :'dord'), 'only 50 are pending');
select dispatch_dealer_order(:'dord', '[{"sku":"S1","units":50,"batch_ref":"BATCH-H1"}]', 'GJ03 AA 1', 'Own van', 'Ravi', 'LR-B', 'EL-CH-77', 'MY-CH-5') as ch2 \gset
select 1 / (case when source_challan_no = 'EL-CH-77' and doc_no = 'MY-CH-5' then 1 else 0 end) as both_challan_numbers_stored from dealer_dispatches where id = :'ch2';
do $$ begin assert (select status from dealer_orders where id = current_setting('t.dord')) = 'Dispatched', 'all units dispatched'; end $$;
reset role;

-- ===== 7. Insufficient batch stock is refused; nothing is half-written =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2'); set role authenticated;
select place_dealer_order('[{"sku":"S1","cartons":20}]') as big \gset
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select dealer_order_action(:'big', 'accept');
select pg_temp.fails(format($q$select dispatch_dealer_order(%L, '[{"sku":"S1","units":480,"batch_ref":"BATCH-H1"}]', 'v', 't', 'd', 'l')$q$, :'big'), 'Not enough stock');
select pg_temp.fails(format($q$select dispatch_dealer_order(%L, '[{"sku":"S1","units":5,"batch_ref":"NO-SUCH-BATCH"}]', 'v', 't', 'd', 'l')$q$, :'big'), 'Not enough stock');
reset role;
do $$ begin
  assert (select on_hand from distributor_stock where distributor_id = 'ELP-DST-0090' and sku = 'S1' and batch_ref = 'BATCH-H1') = 360, 'a refused dispatch leaves stock untouched';
  assert (select count(*) from dealer_dispatches where order_id = current_setting('t.dord')) = 2, 'a refused dispatch writes no challan';
end $$;

-- ===== 8. Low stock: the distributor is told to buy from EarthLabs =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select set_reorder_level('S1', 355);
select dispatch_dealer_order(:'big', '[{"sku":"S1","units":10,"batch_ref":"BATCH-H1"}]', 'GJ03 AA 1', 'Own van', 'Ravi', 'LR-C');
reset role;
do $$ begin assert exists (select 1 from notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and title like 'Low stock%'), 'falling to the reorder level raises a low stock notice'; end $$;

-- ===== 9. Dealer billing sits with the distributor: invoice, ledger, payment and credit limit =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select set_dealer_credit('ELP-DLR-0091', true, 20000, 30, 0, 0, 'test terms');
select issue_dealer_invoice(:'dord') as dinv \gset
do $$ begin
  assert (select debit from dealer_ledger where invoice_id = current_setting('t.dord') or ref = (select id from dealer_invoices where order_id = current_setting('t.dord'))) > 0, 'the invoice debits the dealer ledger';
end $$;
select pg_temp.fails(format($q$select issue_dealer_invoice(%L)$q$, :'dord'), 'already has a dealer invoice');
-- (credit limits are no longer enforced on dealer invoices: migration 040)
select record_dealer_payment('ELP-DLR-0091', 100, 'UPI', 'UTR-H1');
do $$ begin
  assert (select paid from dealer_invoices where order_id = current_setting('t.dord')) = 100, 'a payment is applied to the invoice';
  assert (select status from dealer_invoices where order_id = current_setting('t.dord')) = 'Part paid', 'the invoice shows part paid';
end $$;
select pg_temp.fails($q$update dealer_ledger set debit = 1$q$, 'permission denied|not allowed|cannot');
select pg_temp.fails($q$delete from dealer_ledger$q$, 'permission denied|not allowed|cannot');
reset role;

-- ===== 10. EarthLabs staff cannot read the distributor's dealer billing, credit or ledger =====
do $$ declare u text; t text; n int; begin
  foreach u in array array['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000006'] loop
    perform pg_temp.as_user(u::uuid); set local role authenticated;
    foreach t in array array['dealer_invoices', 'dealer_ledger', 'dealer_credit'] loop
      execute format('select count(*) from public.%I', t) into n;
      assert n = 0, 'staff ' || u || ' must not see ' || t;
    end loop;
    reset role;
  end loop;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c2'); set local role authenticated;
  assert (select count(*) from dealer_invoices) = 1 and (select count(*) from dealer_ledger) >= 1, 'the dealer sees its own invoice and ledger';
  reset role;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c3'); set local role authenticated;
  assert (select count(*) from dealer_invoices) = 0, 'another dealer sees none of it';
  reset role;
end $$;

-- ===== 11. What EarthLabs does see: the order, whether it was received, and which batch went to which dealer =====
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
do $$ declare r record; begin
  select * into r from order_tracking('ELP-DLR-0091') where order_id = current_setting('t.dord');
  assert r.order_id is not null and r.dealer_id = 'ELP-DLR-0091' and r.distributor_id = 'ELP-DST-0090', 'staff see the routed order with dealer and distributor';
  assert r.units_ordered = 120 and r.units_dispatched = 120 and r.challans = 2, 'staff see units and challans';
  assert r.received = false, 'not received until the challans are confirmed';
  assert (select count(*) from order_tracking_lines(current_setting('t.dord'))) = 1, 'staff see the order lines';
  assert (select count(*) from material_trace('BATCH-H1') where dealer_id = 'ELP-DLR-0091') = 3, 'material trace lists every challan line for the batch';
  assert not exists (select 1 from information_schema.columns where table_name in ('order_tracking') and column_name in ('total', 'amount', 'paid', 'price')), 'tracking has no money columns';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2'); set role authenticated;
select confirm_dealer_delivery(id) from dealer_dispatches where order_id = :'dord';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
do $$ declare r record; begin
  select * into r from order_tracking(current_setting('t.dord'));
  assert r.received = true and r.status = 'Delivered' and r.received_at is not null, 'once the dealer confirms, EarthLabs sees the order as received';
end $$;
reset role;

-- ===== 12. Direct dealers (onboarded by EarthLabs) stay fully visible to EarthLabs: orders and billing =====
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
do $$ begin assert exists (select 1 from orders where id = current_setting('t.direct1')), 'staff see the direct dealer''s order'; end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
do $$ begin assert (select count(*) from invoices where partner_id = 'ELP-DLR-0001') >= 1, 'accounts still see EarthLabs invoices of direct partners'; end $$;
reset role;

-- ===== 13. ASM territory scoping =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4'); set role authenticated;
do $$ begin assert (select count(*) from partners where district = 'Surat') >= 1, 'an ASM with no territory sees everything, as before'; end $$;
select pg_temp.fails($q$select set_asm_territories('00000000-0000-0000-0000-0000000000c4', array['Rajkot'])$q$, 'Only Super Admin');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select pg_temp.fails($q$select set_asm_territories('00000000-0000-0000-0000-000000000005', array['Rajkot'])$q$, 'only be assigned to Sales');
select set_asm_territories('00000000-0000-0000-0000-0000000000c4', array['Rajkot', 'Morbi']);
do $$ begin assert (select count(*) from asm_assignments() where user_id = '00000000-0000-0000-0000-0000000000c4' and districts = array['Morbi', 'Rajkot']) = 1, 'super admin sees the assignment'; end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4'); set role authenticated;
do $$ begin
  assert (select count(*) from partners where district = 'Surat') = 0, 'the ASM no longer sees partners outside the assigned districts';
  assert (select count(*) from partners where id in ('ELP-DST-0090','ELP-DLR-0091','ELP-DST-0091','ELP-DLR-0092')) = 4 and (select count(*) from partners where district not in ('Rajkot','Morbi')) = 0, 'the ASM sees partners in the assigned districts';
  assert not exists (select 1 from orders where partner_id = 'ELP-DLR-0001'), 'the ASM does not see orders of partners outside the territory';
  assert exists (select 1 from orders where partner_id = 'ELP-DLR-0092'), 'the ASM sees orders inside the territory';
  assert (select count(*) from order_tracking('')) = 2, 'order tracking is scoped too';
  assert (select count(*) from state_summary()) >= 1, 'the map summary follows the same scope';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
do $$ begin assert (select count(*) from partners where district = 'Surat') >= 1, 'a Sales user without territories is unaffected'; end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin assert (select count(*) from partners where district = 'Surat') >= 1, 'Super Admin is never scoped'; end $$;
select set_asm_territories('00000000-0000-0000-0000-0000000000c4', array[]::text[]);
reset role;

-- ===== 14. Batch recall and WhatsApp actions =====
select pg_temp.as_user('00000000-0000-0000-0000-000000000006'); set role authenticated;
do $$ begin
  assert (select count(*) from batch_recall('BATCH-H1') where level = 'EarthLabs to partner' and to_id = 'ELP-DST-0090') >= 1, 'recall shows the EarthLabs dispatch to the distributor';
  assert (select count(*) from batch_recall('BATCH-H1') where level = 'Distributor to dealer' and to_id = 'ELP-DLR-0091') = 3, 'recall shows each distributor dispatch to the dealer';
  assert (select sum(units) from batch_recall('BATCH-H1') where level = 'Still with distributor') = 350, 'recall shows what is still on the distributor''s shelf';
end $$;
select pg_temp.fails($q$select * from batch_recall('B')$q$, 'at least 3');
select pg_temp.fails($q$select batch_recall_notify('BATCH-H1', 'x')$q$, 'Only Super Admin');
select pg_temp.fails($q$select whatsapp_broadcast('{}', 'hello')$q$, 'Only Sales and Super Admin');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2'); set role authenticated;
select pg_temp.fails($q$select * from batch_recall('BATCH-H1')$q$, 'Only EarthLabs staff');
select pg_temp.fails($q$select whatsapp_broadcast('{}', 'hello')$q$, 'Not allowed');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ declare n int; begin
  n := batch_recall_notify('BATCH-H1', 'Please hold stock of batch BATCH-H1 until further notice.');
  assert n = 2, 'the notice reaches the distributor and the dealer: ' || n;
  assert (select count(*) from audit_log where action = 'RECALL_NOTICE' and row_key = 'BATCH-H1') = 1, 'the recall notice is audited';
end $$;
select pg_temp.fails($q$select whatsapp_broadcast('{"types":["DLR"]}', 'Scheme live')$q$, 'not switched on');
reset role;
update settings set value = '{"enabled": true}' where key = 'whatsapp';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
do $$ declare n int; begin
  assert (select count(*) from whatsapp_audience('{}')) = 1 and (select partner_id from whatsapp_audience('{}')) = 'ELP-DLR-0091', 'a distributor''s audience is its own dealers only';
  n := whatsapp_broadcast('{}', 'New scheme this week');
  assert n = 1, 'one dealer is queued: ' || n;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
do $$ declare n int; begin
  n := whatsapp_broadcast('{"districts":["Morbi"]}', 'Visit us');
  assert n = 1, 'sales can target a district: ' || n;
end $$;
reset role;
do $$ begin
  assert exists (select 1 from whatsapp_outbox where to_phone = '919800000091' and body = 'New scheme this week' and status = 'queued'), 'the message is queued with a country-coded number';
  assert exists (select 1 from whatsapp_outbox where to_phone = '919800000092' and body = 'Visit us'), 'the district message is queued';
  assert (select count(*) from audit_log where action = 'WHATSAPP_BROADCAST') = 2, 'both broadcasts are audited';
end $$;
update settings set value = '{"enabled": false}' where key = 'whatsapp';


-- ===== extra: a dealer who registers through a distributor's referral is linked on approval =====
reset role;
select set_config('t.aid', gen_random_uuid()::text, false);
insert into applications(id, type_code, business_name, contact_name, phone, email, state, district, answers)
values (current_setting('t.aid')::uuid, 'DLR', 'Linked By Referral', 'Mehul', '9822222222', 'm@m.com', 'Gujarat', 'Rajkot', '{"referral":"ELP-DST-0090"}');
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ declare aid uuid := current_setting('t.aid')::uuid; pid text; begin
  assert (select referred_by from applications where id = aid) = 'ELP-DST-0090', 'referral code is attributed';
  pid := approve_application(aid, 'DLR', 'Rajkot', false, 1, 5, null);
  assert public.relationship_at(pid) = 'ELP-DST-0090', 'the dealer is linked to the referring distributor on approval';
  assert (select parent_id from partners where id = pid) = 'ELP-DST-0090', 'the dealer''s parent distributor is set so the Dealers list shows it';
end $$;
reset role;
do $$ begin assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and title = 'Your referred dealer is approved') = 1, 'the distributor is told'; end $$;
select 'HYBRID 14 SCENARIOS PASSED' as result;
