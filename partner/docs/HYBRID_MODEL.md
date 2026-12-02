# Hybrid distribution model (EPDMS 1.0 enhancement, migration 035)

Not a rebuild: existing registration, approval, agreement, order, invoice and batch flows are untouched.

## Added
- **Effective-dated relationships** (`partner_relationships`): every distributor assignment has a start, end and reason; reassignment closes the old row and opens a new one. History cannot be deleted or rewritten. `relationship_at(partner, date)` answers "who was responsible then". `reassign_all_partners` replaces a distributor (Super Admin).
- **Referral onboarding**: public registration accepts `?ref=<distributor Partner ID>`; stored on the application and carried to the partner (`original_referrer_id`, `registration_source`). The distributor can only refer (`refer_dealer`, duplicate check on mobile and GSTIN); EarthLabs still verifies, approves, assigns and links.
- **Order attribution**: `order_source` (direct_dealer / distributor_generated), `created_by_role`, `assigned_distributor_id`, `fulfilment_partner_id`, `territory`. `place_order_for_dealer` lets a distributor order for its own dealer; origin never changes.
- **Separate ledgers**: `dealer_invoices`, `dealer_ledger` (distributor to dealer) are separate from EarthLabs `invoices` / `ledger_entries` (now labelled `seller_id`).
- **Dealer credit**: `dealer_credit`, policy in setting `dealer_credit_policy`; limits above the approval threshold wait for Super Admin (`decide_dealer_credit`).
- **Distributor screen** `/distributor/`: KPIs, referral link, credit terms, payment recording, dealer invoices, requests to EarthLabs.
- Distributors cannot approve partners, change IDs, delete, transfer dealers, change pricing or schemes (no write policies; every action is a checked function).

## Not in this change (next steps)
Partial-dispatch challan table for distributor-to-dealer, batch traceability search/recall UI, C&F/super-stockist stock allocation, India district map layers, scheme visibility tests per scenario 9, ASM territory scoping, WhatsApp marketing actions. The existing batch-challan sync and invoice-per-challan flow are unchanged.

## Apply
Run `supabase/migrations/20261201000035_hybrid_distribution_model.sql` once (additive; back-fills existing partners and orders). Then deploy the static build.

## Distributor-managed stock fulfilment (added)
- A dealer who has a distributor orders from that distributor (`place_dealer_order`); the distributor can also order for the dealer (`place_dealer_order_for`). These are `dealer_orders`, kept apart from EarthLabs `orders`, so they never enter EarthLabs approval, payment or stock reservation.
- The distributor accepts, dispatches from its own batch-wise stock (`dispatch_dealer_order`, full or partial challans, pending units tracked), then invoices the dealer and collects payment.
- Distributor stock rises automatically when EarthLabs delivers the distributor's own purchase order, and falls on dispatch. Reorder levels raise an alert; "Order from EarthLabs" places a normal EarthLabs order.
- EarthLabs staff see only `material_trace()` (product, batch, units, distributor, dealer, challan) plus distributor stock levels, on the "Material to dealers" screen. Dealer prices, invoices, credit and payments are visible only to the distributor and the dealer (RLS).
- Dealer-order tables have no staff read policy. If EarthLabs later wants financial visibility, add a staff select policy to `dealer_invoices` and `dealer_ledger`.
