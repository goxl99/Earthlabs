\set ON_ERROR_STOP on
-- Ordering rules and partner transfer (migration 039). Runs after hierarchy_test.
-- Uses fixtures from hybrid_test.sql: distributor ELP-DST-0090 (user ...c1), linked dealer ELP-DLR-0091 (user ...c2), SKU S1. New: direct dealer ELP-DLR-0093 (user ...c5).
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), false); end $$;
create or replace function pg_temp.fails(q text, pat text) returns void language plpgsql as $$
begin execute q; raise exception 'EXPECTED_FAILURE_DID_NOT_HAPPEN: %', q;
exception when others then
  if sqlerrm like 'EXPECTED_FAILURE_DID_NOT_HAPPEN%' then raise; end if;
  if sqlerrm !~* pat then raise exception 'Wrong error for [%]: got [%], wanted [%]', q, sqlerrm, pat; end if;
end $$;
reset role;
insert into auth.users(id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c5', 'dlr93@x', '{}');
insert into partners(id, type_code, name, state, district, status, phone) values ('ELP-DLR-0093', 'DLR', 'Direct Dealer Created By Company', 'Gujarat', 'Rajkot', 'Active', '9800000093');
update profiles set role = 'dealer', active = true, partner_id = 'ELP-DLR-0093' where id = '00000000-0000-0000-0000-0000000000c5';
update partners set email = 'dlr93@example.test' where id = 'ELP-DLR-0093';
insert into agreements(partner_id, status, signed_path, signed_at) values ('ELP-DLR-0093', 'Signed', 'ELP-DLR-0093/mou.pdf', now());

-- A distributor cannot order on behalf of a dealer (the function is gone), only for himself.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select pg_temp.fails($q$select place_dealer_order_for('ELP-DLR-0091', '[{"sku":"S1","cartons":5}]')$q$, 'does not exist');
select place_order('[{"sku":"S1","cartons":5}]') as own \gset
select set_config('t.own', :'own', false);
reset role;
do $$ begin assert (select partner_id from orders where id = current_setting('t.own')) = 'ELP-DST-0090', 'the distributor''s own order is in his name'; end $$;

-- A direct dealer created by the company orders from the company, and EarthLabs sees that order.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5'); set role authenticated;
select place_order('[{"sku":"S1","cartons":5}]') as dir \gset
select set_config('t.dir', :'dir', false);
select pg_temp.fails($q$select place_dealer_order('[{"sku":"S1","cartons":5}]')$q$, 'No distributor');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin assert (select count(*) from orders where id = current_setting('t.dir')) = 1, 'EarthLabs sees a direct dealer''s order'; end $$;
select partner_open_company_orders('ELP-DLR-0093') as open_n \gset
select set_config('t.open_n', :'open_n', false);
do $$ begin assert current_setting('t.open_n')::int = 1, 'one order is still open with EarthLabs'; end $$;

-- Partner transfer: the company links the direct dealer to the distributor. Both sides are told.
select set_partner_parent('ELP-DLR-0093', 'ELP-DST-0090', 'Account transfer to distributor');
reset role;
do $$ begin
  assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c5' and title like 'You are now linked%') = 1, 'the dealer is told';
  assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and title = 'A dealer has been linked to you' and body like '%ELP-DLR-0093%') = 1, 'the distributor is told';
end $$;
-- After the transfer the dealer orders from the distributor; the order is the distributor's, not the company's.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5'); set role authenticated;
select pg_temp.fails($q$select place_order('[{"sku":"S1","cartons":5}]')$q$, 'go to your distributor');
select place_dealer_order('[{"sku":"S1","cartons":5}]') as dd \gset
select set_config('t.dd', :'dd', false);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
do $$ begin assert (select count(*) from dealer_orders where id = current_setting('t.dd')) = 1, 'the linked distributor sees the dealer order'; end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert (select count(*) from dealer_orders where id = current_setting('t.dd')) = 0, 'EarthLabs does not see the dealer order';
  assert (select count(*) from orders where partner_id = 'ELP-DLR-0093') = 1, 'EarthLabs only has the order placed before the transfer';
end $$;
reset role;

select set_config('t.mail0', count(*)::text, false) from email_outbox where to_email = 'dlr93@example.test';
-- Collections between distributor and dealer: dealer is told of the invoice, a reminder and a payment; a stranger cannot remind.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select dealer_order_action(:'dd', 'accept');
select issue_dealer_invoice(:'dd') as dinv \gset
select remind_dealer_payment('ELP-DLR-0093', :'dinv', 'Please pay this week') as nrem \gset
select record_dealer_payment('ELP-DLR-0093', 100, 'UPI', 'UTR-T1', :'dinv', null);
reset role;
do $$ begin
  assert current_setting('t.nrem', true) is null or true;
  assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c5' and title like 'Invoice DI/%issued') = 1, 'dealer told of the invoice';
  assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c5' and title like 'Payment reminder%') = 1, 'dealer gets the reminder';
  assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c5' and title = 'Payment recorded') = 1, 'dealer told of the payment';
  assert (select count(*) from email_outbox where to_email = 'dlr93@example.test') = current_setting('t.mail0')::int, 'nothing a distributor does is e-mailed to his dealer from EarthLabs';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
select notify_partner('ELP-DLR-0093', 'EarthLabs notice', 'From EarthLabs itself', '/notifications/');
do $$ begin assert (select count(*) from email_outbox where to_email = 'dlr93@example.test') = current_setting('t.mail0')::int + 1, 'EarthLabs''s own notices are still e-mailed'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select pg_temp.fails($q$select remind_dealer_payment('ELP-DLR-0093')$q$, 'not assigned');
reset role;

-- Distributor's own invoice / challan documents: attached only to his own records and his own dealer folder.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select adjust_distributor_stock('S1', 'UNBATCHED', 100, 'Opening stock for test', true);
select dispatch_dealer_order(:'dd', '[{"sku":"S1","units":24,"batch_ref":"UNBATCHED"}]'::jsonb, 'GJ01', 'T', 'D', 'LR1') as dch \gset
select attach_dealer_document('invoice', :'dinv', 'ELP-DST-0090/ELP-DLR-0093/inv.pdf', 'inv.pdf', 'INV-2026/77');
select attach_dealer_document('challan', :'dch', 'ELP-DST-0090/ELP-DLR-0093/ch.pdf', 'ch.pdf', 'CH-9');
select pg_temp.fails($q$select attach_dealer_document('invoice', 'DI/NOPE/1', 'ELP-DST-0090/ELP-DLR-0093/x.pdf', 'x.pdf')$q$, 'not yours');
select pg_temp.fails($q$select attach_dealer_document('invoice', (select id from dealer_invoices limit 1), 'ELP-DST-0090/ELP-DLR-9999/x.pdf', 'x.pdf')$q$, 'own dealer folder');
reset role;
do $$ begin
  assert (select doc_no from dealer_invoices where file_path like '%inv.pdf') = 'INV-2026/77', 'his own invoice number is kept';
  assert (select file_name from dealer_dispatches where file_path like '%ch.pdf') = 'ch.pdf', 'challan file is attached';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5'); set role authenticated;
select pg_temp.fails($q$select attach_dealer_document('invoice', (select id from dealer_invoices limit 1), 'ELP-DST-0090/ELP-DLR-0093/x.pdf', 'x.pdf')$q$, 'Only a distributor');
do $$ begin assert (select count(*) from dealer_invoices where file_path is not null) = 1, 'the dealer sees the attached invoice document'; end $$;
reset role;

-- Transfer back: the dealer is direct again.
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select set_partner_parent('ELP-DLR-0093', null, 'Back to direct');
reset role;
do $$ begin assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c5' and title = 'You now order directly from EarthLabs') = 1, 'the dealer is told it is direct again'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5'); set role authenticated;
select place_order('[{"sku":"S1","cartons":5}]');
reset role;

-- Change partner type: Super Admin only, ID stays, new agreement of the right kind, profile role follows.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5'); set role authenticated;
select pg_temp.fails($q$select change_partner_type('ELP-DLR-0093', 'DST', 'x')$q$, 'Only Super Admin');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select pg_temp.fails($q$select change_partner_type('ELP-DLR-0093', 'DST', '')$q$, 'reason');
select change_partner_type('ELP-DLR-0093', 'DST', 'Test: registered as distributor');
reset role;
do $$ begin
  assert (select type_code from partners where id = 'ELP-DLR-0093') = 'DST', 'now a distributor';
  assert (select role from profiles where id = '00000000-0000-0000-0000-0000000000c5') = 'distributor', 'login role follows the type';
  assert (select count(*) from agreements where partner_id = 'ELP-DLR-0093' and status = 'Draft') = 1, 'a new agreement is prepared';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select change_partner_type('ELP-DLR-0093', 'DLR', 'Test: back to dealer');
reset role;
do $$ begin assert (select role from profiles where id = '00000000-0000-0000-0000-0000000000c5') = 'dealer', 'role back to dealer'; end $$;
\echo TRANSFER AND ORDERING RULE TESTS PASSED
