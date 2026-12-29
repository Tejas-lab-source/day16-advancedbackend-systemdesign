// The CQRS way: the answers are already prepared, so every query is a short read from one table.
import { setTimeout as sleep } from "node:timers/promises";
import type { Pool } from "../shared/db.ts";
import { HOURS_SHOWN, TOP_COUNT, type CustomerRow, type ReportName } from "../shared/reports.ts";

const CUSTOMER_COLUMNS = `customer_id AS "customerId", name, city, orders, cancelled,
  spent_cents AS "spentCents", last_order_at AS "lastOrderAt"`;

const SQL: Record<ReportName, string> = {
  "sales-per-hour": `
    SELECT hour, orders, cancelled, revenue_cents AS "revenueCents"
    FROM sales_per_hour
    WHERE hour >= date_trunc('hour', now()) - make_interval(hours => ${HOURS_SHOWN - 1})
    ORDER BY hour`,

  "top-products": `
    SELECT product_id AS "productId", name, category, units, revenue_cents AS "revenueCents"
    FROM product_sales WHERE units > 0 ORDER BY revenue_cents DESC, product_id LIMIT ${TOP_COUNT}`,

  "top-customers": `
    SELECT ${CUSTOMER_COLUMNS}
    FROM customer_summary ORDER BY spent_cents DESC, customer_id LIMIT ${TOP_COUNT}`,
};

export async function readReport(pool: Pool, name: ReportName): Promise<unknown[]> {
  return (await pool.query(SQL[name])).rows;
}

export async function readSideTotals(pool: Pool): Promise<{ orders: number; cancelled: number; dataAsOf: Date | null }> {
  const { rows } = await pool.query(
    `SELECT coalesce(sum(orders), 0)::bigint AS orders, coalesce(sum(cancelled), 0)::bigint AS cancelled,
            (SELECT last_event_at FROM checkpoint) AS "dataAsOf"
     FROM sales_per_hour`,
  );
  return rows[0];
}

export async function customerSummary(pool: Pool, customerId: number): Promise<CustomerRow | null> {
  const { rows } = await pool.query(`SELECT ${CUSTOMER_COLUMNS} FROM customer_summary WHERE customer_id = $1`, [customerId]);
  return rows[0] ?? null;
}

/**
 * READ YOUR OWN WRITES: wait until the read side has applied one given event.
 * Returns false when time is up. Then the caller shows old data and says so.
 */
export async function waitForEvent(pool: Pool, eventId: number, maxWaitMs: number): Promise<boolean> {
  const deadline = performance.now() + maxWaitMs;
  while (true) {
    const { rowCount } = await pool.query("SELECT 1 FROM processed_events WHERE event_id = $1", [eventId]);
    if (rowCount) return true;
    if (performance.now() >= deadline) return false;
    await sleep(50);
  }
}
