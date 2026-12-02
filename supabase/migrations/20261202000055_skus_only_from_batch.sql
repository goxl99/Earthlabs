-- SKUs are created only in Batch Management. EPDMS receives them through an approved Batch proposal (decide_batch_proposal inserts the draft);
-- nobody, including Super Admin, can add a SKU by hand any more. Editing price, margins and status stays with Super Admin.
drop policy if exists skus_write_ins on public.skus;
