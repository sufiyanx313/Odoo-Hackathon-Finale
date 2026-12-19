const gstRate = process.env.COURSE_GST_PCT || '18';

async function createInvoice(client, enrollmentId) {
  const { rows: [invoice] } = await client.query(`
    WITH n AS (SELECT nextval('public.invoices_id_seq') AS id)
    INSERT INTO public.invoices (id, enrollment_id, bill_no)
    SELECT id, $1, 'FG-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || id
    FROM n RETURNING id`, [enrollmentId]);

  return invoice.id;
}

async function addSchoolCharge(client, invoiceId, description, price, category = 'course', slotId = null) {
  await client.query(`
    WITH price AS (
      SELECT $3::numeric AS gross, $4::numeric AS rate
    ), candidate AS (
      SELECT gross, rate, floor(gross * 10000 / (100 + rate)) / 100 AS lower_base
      FROM price
    ), taxable AS (
      SELECT gross, rate,
             CASE WHEN lower_base + 0.01 + round((lower_base + 0.01) * rate / 100, 2) <= gross
                  THEN lower_base + 0.01 ELSE lower_base END AS base
      FROM candidate
    ), invoice_lines AS (
      SELECT $2::text AS description, base, rate, $5::text AS category, $6::int AS slot_id FROM taxable
      UNION ALL
      SELECT 'GST-inclusive rounding adjustment', gross - base - round(base * rate / 100, 2), 0, 'course', NULL
      FROM taxable WHERE gross > base + round(base * rate / 100, 2)
    )
    INSERT INTO public.invoice_items (invoice_id, category, description, base, gst_pct, slot_id)
    SELECT $1, category, description, base, rate, slot_id FROM invoice_lines`,
  [invoiceId, description, price, gstRate, category, slotId]);
}

module.exports = { createInvoice, addSchoolCharge };
