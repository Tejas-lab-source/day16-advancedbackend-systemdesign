// The "no CQRS" way: calculate each report from the write tables, every time.
// It is here only so the dashboard can compare. The charts never use it.
import type { Pool } from "../shared/db.ts";
import { HOURS_SHOWN, TOP_COUNT, type ReportName } from "../shared/reports.ts";

const SQL: Record<ReportName, string> = {
  "sales-per-hour": `
    SELECT date_trunc('hour', placed_at) AS hour,
           count(*) FILTER (WHERE status = 'PLACED')    AS orders,
           count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled,
           coalesce(sum(total_cents) FILTER (WHERE status = 'PLACED'), 0)::bigint AS "revenueCents"
    FROM orders
    WHERE placed_at >= date_trunc('hour', now()) - make_interval(hours => ${HOURS_SHOWN - 1})
    GROUP BY 1 ORDER BY 1`,

  "top-products": `
    SELECT p.id AS "productId", p.name, p.category,
           sum(i.quantity) AS units,
           sum(i.quantity * i.unit_price_cents)::bigint AS "revenueCents"
    FROM order_items i
    JOIN orders o   ON o.id = i.order_id AND o.status = 'PLACED'
    JOIN products p ON p.id = i.product_id
    GROUP BY p.id ORDER BY "revenueCents" DESC, p.id LIMIT ${TOP_COUNT}`,

  "top-customers": `
    SELECT c.id AS "customerId", c.name, c.city,
           count(*) FILTER (WHERE o.status = 'PLACED')    AS orders,
           count(*) FILTER (WHERE o.status = 'CANCELLED') AS cancelled,
           coalesce(sum(o.total_cents) FILTER (WHERE o.status = 'PLACED'), 0)::bigint AS "spentCents",
           max(o.placed_at) AS "lastOrderAt"
    FROM orders o JOIN customers c ON c.id = o.customer_id
    GROUP BY c.id ORDER BY "spentCents" DESC, c.id LIMIT ${TOP_COUNT}`,
};

export async function directReport(pool: Pool, name: ReportName): Promise<unknown[]> {
  return (await pool.query(SQL[name])).rows;
}

/** Totals the write side knows right now. The dashboard shows them next to the read side's totals. */
export async function writeSideTotals(pool: Pool): Promise<{ orders: number; cancelled: number }> {
  const { rows } = await pool.query(
    `SELECT count(*) FILTER (WHERE status = 'PLACED') AS orders,
            count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled FROM orders`,
  );
  return rows[0];
}
