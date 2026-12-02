\set ON_ERROR_STOP on
-- Pricing model (migration 044). Fixtures from hybrid/transfer tests: distributor ELP-DST-0090 (user ...c1), dealer ELP-DLR-0093 (user ...c5, linked to it), SKU S1.
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), false); end $$;
create or replace function pg_temp.fails(q text, pat text) returns void language plpgsql as $$
begin execute q; raise exception 'EXPECTED_FAILURE_DID_NOT_HAPPEN: %', q;
exception when others then
  if sqlerrm like 'EXPECTED_FAILURE_DID_NOT_HAPPEN%' then raise; end if;
  if sqlerrm !~* pat then raise exception 'Wrong error for [%]: got [%], wanted [%]', q, sqlerrm, pat; end if;
end $$;
reset role;
-- 1) The dealer's landed price is the same from EarthLabs or a distributor; the distributor buys cheaper by his commission only.
do $$ declare mrp_ numeric; dm numeric; sm numeric; base numeric; begin
  select mrp into mrp_ from skus where sku = 'S1'; base := mrp_ / 1.18;
  dm := dealer_margin_pct('S1');
  select coalesce((select margin_pct from sku_margins where sku='S1' and type_code='DST'), (select d.margin_pct from margin_slabs d join skus k on k.slab = d.slab where d.type_code='DST' and k.sku='S1')) into sm;
  assert unit_price('ELP-DLR-0093', 'S1') = round(base * (1 - dm/100), 4), 'dealer price';
  assert unit_price('ELP-DLR-0091', 'S1') = unit_price('ELP-DLR-0093', 'S1'), 'a dealer pays the same landed price direct or through a distributor';
  assert unit_price('ELP-DST-0090', 'S1') = round(base * (1 - dm/100) * (1 - sm/100), 4), 'distributor commission comes off the dealer price';
  assert unit_price('ELP-DST-0090', 'S1') < unit_price('ELP-DLR-0093', 'S1'), 'the distributor buys below what he bills the dealer';
end $$;

-- make sure the dealer is linked to the distributor
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin if relationship_at('ELP-DLR-0093') is distinct from 'ELP-DST-0090' then perform set_partner_parent('ELP-DLR-0093', 'ELP-DST-0090', 'pricing test'); end if; end $$;
reset role;
-- 2) The distributor may raise or lower the invoice price, but not above MRP.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5'); set role authenticated;
select place_dealer_order('[{"sku":"S1","cartons":5}]') as o1 \gset
select place_dealer_order('[{"sku":"S1","cartons":5}]') as o2 \gset
select set_config('t.o1', :'o1', false); select set_config('t.o2', :'o2', false);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select dealer_order_action(:'o1', 'accept'); select dealer_order_action(:'o2', 'accept');
select pg_temp.fails(format($q$select issue_dealer_invoice(%L, '{"S1": 100000}')$q$, :'o1'), 'above the MRP');
select pg_temp.fails(format($q$select issue_dealer_invoice(%L, '{"S1": 0}')$q$, :'o1'), 'above zero');
select issue_dealer_invoice(:'o1') as i_std \gset
select set_config('t.i_std', :'i_std', false);
reset role;
do $$ begin assert (select unit_price from dealer_invoice_lines where invoice_id = current_setting('t.i_std')) = (select std_price from dealer_invoice_lines where invoice_id = current_setting('t.i_std')), 'no override keeps the standard price'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select issue_dealer_invoice(:'o2', jsonb_build_object('S1', round((select unit_price from dealer_order_lines where order_id = :'o2') * 0.9, 4))) as i_low \gset
select set_config('t.i_low', :'i_low', false);
reset role;
do $$ begin
  assert (select total from dealer_invoices where id = current_setting('t.i_low')) < (select total from dealer_invoices where id = current_setting('t.i_std')), 'a lower price lowers the invoice';
  assert (select debit from dealer_ledger where invoice_id = current_setting('t.i_low') and kind = 'invoice') = (select total from dealer_invoices where id = current_setting('t.i_low')), 'ledger carries the billed value';
end $$;

-- 3) The dealer sees the invoice and marks it paid; the distributor is told, then confirms by recording the payment.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5'); set role authenticated;
do $$ begin assert (select count(*) from dealer_invoice_lines where invoice_id = current_setting('t.i_low')) = 1, 'dealer sees the lines of his invoice'; end $$;
select dealer_mark_paid(current_setting('t.i_low'), 'UTR-D1', 'UPI');
reset role;
do $$ begin
  assert (select dealer_marked_on from dealer_invoices where id = current_setting('t.i_low')) is not null, 'marked by dealer';
  assert (select status from dealer_invoices where id = current_setting('t.i_low')) = 'Unpaid', 'still unpaid until the distributor confirms';
  assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and title like 'Dealer marked%') = 1, 'distributor told';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1'); set role authenticated;
select record_dealer_payment('ELP-DLR-0093', (select total from dealer_invoices where id = current_setting('t.i_low')), 'UPI', 'UTR-D1', current_setting('t.i_low'), null);
reset role;
do $$ begin assert (select status from dealer_invoices where id = current_setting('t.i_low')) = 'Paid' and (select dealer_marked_on from dealer_invoices where id = current_setting('t.i_low')) is null, 'paid and flag cleared'; end $$;
-- Strangers cannot mark it
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2'); set role authenticated;
select pg_temp.fails(format($q$select dealer_mark_paid(%L)$q$, current_setting('t.i_std')), 'not yours');
reset role;
select 'PRICING TESTS PASSED';
