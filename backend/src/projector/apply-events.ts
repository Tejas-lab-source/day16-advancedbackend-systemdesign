// THE PROJECTION: turns events into the three ready-made views.
import type { Client } from "../shared/db.ts";
import type { StoreEvent } from "../shared/events.ts";

/**
 * Applies a batch and returns how many events were new.
 * Must run in one transaction: the "already processed" marks and the views change together.
 */
export async function applyEvents(tx: Client, events: StoreEvent[]): Promise<number> {
  const fresh = await keepOnlyNewEvents(tx, events);
  if (fresh.length === 0) return 0;

  const hours = new Map<string, { orders: number; cancelled: number; revenue: number }>();
  const products = new Map<number, { name: string; category: string; units: number; revenue: number }>();
  const customers = new Map<number, { name: string; city: string; orders: number; cancelled: number; spent: number; last: string }>();

  // First add up the changes in memory, then write one row per hour / product / customer.
  for (const { type, payload: order } of fresh) {
    // A cancel is the same order with the opposite sign. Adding works in any order,
    // so the result is right even if the cancel arrives before the order.
    const sign = type === "OrderPlaced" ? 1 : -1;
    const cancelled = type === "OrderCancelled" ? 1 : 0;

    // Use the time the order was PLACED, so a cancel corrects the hour that had the sale.
    const hourKey = `${order.placedAt.slice(0, 13)}:00:00Z`;
    const hour = getOrAdd(hours, hourKey, () => ({ orders: 0, cancelled: 0, revenue: 0 }));
    hour.orders += sign;
    hour.cancelled += cancelled;
    hour.revenue += sign * order.totalCents;

    for (const item of order.items) {
      const product = getOrAdd(products, item.productId, () => ({ name: item.name, category: item.category, units: 0, revenue: 0 }));
      product.units += sign * item.quantity;
      product.revenue += sign * item.lineCents;
    }

    const customer = getOrAdd(customers, order.customerId, () =>
      ({ name: order.customerName, city: order.city, orders: 0, cancelled: 0, spent: 0, last: order.placedAt }));
    customer.orders += sign;
    customer.cancelled += cancelled;
    customer.spent += sign * order.totalCents;
    if (order.placedAt > customer.last) customer.last = order.placedAt;
  }

  const h = [...hours.values()];
  await tx.query(
    `INSERT INTO sales_per_hour AS v (hour, orders, cancelled, revenue_cents)
     SELECT * FROM unnest($1::timestamptz[], $2::bigint[], $3::bigint[], $4::bigint[])
     ON CONFLICT (hour) DO UPDATE SET
       orders = v.orders + excluded.orders,
       cancelled = v.cancelled + excluded.cancelled,
       revenue_cents = v.revenue_cents + excluded.revenue_cents`,
    [[...hours.keys()], h.map((x) => x.orders), h.map((x) => x.cancelled), h.map((x) => x.revenue)],
  );

  const p = [...products.values()];
  await tx.query(
    `INSERT INTO product_sales AS v (product_id, name, category, units, revenue_cents)
     SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[], $4::bigint[], $5::bigint[])
     ON CONFLICT (product_id) DO UPDATE SET
       units = v.units + excluded.units,
       revenue_cents = v.revenue_cents + excluded.revenue_cents`,
    [[...products.keys()], p.map((x) => x.name), p.map((x) => x.category), p.map((x) => x.units), p.map((x) => x.revenue)],
  );

  const c = [...customers.values()];
  await tx.query(
    `INSERT INTO customer_summary AS v (customer_id, name, city, orders, cancelled, spent_cents, last_order_at)
     SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[], $4::bigint[], $5::bigint[], $6::bigint[], $7::timestamptz[])
     ON CONFLICT (customer_id) DO UPDATE SET
       orders = v.orders + excluded.orders,
       cancelled = v.cancelled + excluded.cancelled,
       spent_cents = v.spent_cents + excluded.spent_cents,
       last_order_at = greatest(v.last_order_at, excluded.last_order_at)`,
    [[...customers.keys()], c.map((x) => x.name), c.map((x) => x.city), c.map((x) => x.orders),
      c.map((x) => x.cancelled), c.map((x) => x.spent), c.map((x) => x.last)],
  );
  return fresh.length;
}

/** IDEMPOTENCY: an event id can be inserted only once, so a repeated event is dropped here. */
async function keepOnlyNewEvents(tx: Client, events: StoreEvent[]): Promise<StoreEvent[]> {
  const { rows } = await tx.query(
    `INSERT INTO processed_events (event_id) SELECT unnest($1::bigint[])
     ON CONFLICT DO NOTHING RETURNING event_id`,
    [events.map((event) => event.id)],
  );
  const newIds = new Set(rows.map((row) => row.event_id));
  // delete() returns true only the first time, so a duplicate inside the same batch is dropped too.
  return events.filter((event) => newIds.delete(event.id));
}

function getOrAdd<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) map.set(key, (value = create()));
  return value;
}
