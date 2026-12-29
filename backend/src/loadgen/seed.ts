// Creates SIMULATED history, so there is enough data to compare query times.
// It writes in bulk for speed. Each batch is still one transaction with its outbox events,
// so the read side is filled by the projector in the normal way.
import { inTransaction, type Pool } from "../shared/db.ts";

export const CUSTOMER_COUNT = 5000;
export const PRODUCT_COUNT = 200;
export const LIMITED_PRODUCT_ID = PRODUCT_COUNT + 1; // only 3 in stock, to show a business rule saying no
const BATCH = 20_000;

export async function seedCatalog(pool: Pool): Promise<void> {
  await inTransaction(pool, async (tx) => {
    await tx.query(`
      INSERT INTO customers (id, name, city)
      SELECT n,
        (ARRAY['Asha','Ben','Chen','Divya','Elena','Farid','Grace','Hiro','Ines','Jonas'])[1 + n % 10] || ' ' ||
        (ARRAY['Rao','Smith','Wei','Costa','Khan','Meyer','Okoye','Sato','Silva','Berg'])[1 + (n / 10) % 10] || ' #' || n,
        (ARRAY['Mumbai','London','Berlin','Lagos','Tokyo','Lisbon','Toronto'])[1 + n % 7]
      FROM generate_series(1, ${CUSTOMER_COUNT}) AS n`);
    await tx.query(`
      INSERT INTO products (id, name, category, price_cents, stock)
      SELECT n,
        (ARRAY['Classic','Compact','Pro','Eco','Travel','Smart','Mini','Ultra','Soft','Bold'])[1 + (n * 7 + n / 20) % 10] || ' ' ||
        (ARRAY['Backpack','Keyboard','Lamp','Mug','Headphones','Notebook','Chair','Bottle','Jacket','Speaker',
               'Mouse','Clock','Blanket','Kettle','Webcam','Planner','Desk','Tumbler','Hoodie','Charger'])[1 + n % 20],
        (ARRAY['Bags','Tech','Home','Kitchen','Tech','Office','Home','Kitchen','Clothing','Tech',
               'Tech','Home','Home','Kitchen','Tech','Office','Home','Kitchen','Clothing','Tech'])[1 + n % 20],
        900 + (n * 7919) % 9000,
        10000000
      FROM generate_series(1, ${PRODUCT_COUNT}) AS n
      UNION ALL SELECT ${LIMITED_PRODUCT_ID}, 'Signed Poster (only 3!)', 'Home', 4900, 3`);
  });
}

export async function seedOrders(pool: Pool, total: number, onProgress: (done: number) => void = () => {}): Promise<void> {
  for (let done = 0; done < total;) {
    const size = Math.min(BATCH, total - done);
    await seedBatch(pool, size);
    onProgress((done += size));
  }
  // Fresh statistics, so PostgreSQL picks good plans and the comparison is fair.
  await pool.query("VACUUM ANALYZE");
}

function seedBatch(pool: Pool, size: number): Promise<void> {
  return inTransaction(pool, async (tx) => {
    // Orders over the last 7 days, busiest around midday. 8% are cancelled.
    // power(random(), 2) prefers small ids, so some products and customers are more popular.
    await tx.query(`
      CREATE TEMP TABLE new_orders ON COMMIT DROP AS
      SELECT nextval(pg_get_serial_sequence('orders', 'id')) AS id,
             1 + floor(power(random(), 2) * ${CUSTOMER_COUNT})::bigint AS customer_id,
             random() < 0.08 AS is_cancelled,
             1 + floor(random() * 4)::int AS item_count,
             t - CASE WHEN t > now() THEN interval '7 days' ELSE interval '0' END AS placed_at
      FROM (SELECT date_trunc('day', now()) - floor(random() * 7) * interval '1 day'
                   + (random() + random()) * interval '12 hours' AS t
            FROM generate_series(1, ${size})) AS times`);
    await tx.query(`
      CREATE TEMP TABLE new_items ON COMMIT DROP AS
      SELECT DISTINCT ON (order_id, product_id) picks.*, p.price_cents, p.name, p.category
      FROM (SELECT o.id AS order_id,
                   1 + floor(power(random(), 2) * ${PRODUCT_COUNT})::bigint AS product_id,
                   1 + floor(random() * 3)::int AS quantity
            FROM new_orders o CROSS JOIN LATERAL generate_series(1, o.item_count)) AS picks
      JOIN products p ON p.id = picks.product_id`);
    await tx.query(`
      CREATE TEMP TABLE new_payloads ON COMMIT DROP AS
      SELECT o.id, o.customer_id, o.is_cancelled, o.placed_at, sum(i.quantity * i.price_cents)::bigint AS total_cents,
        jsonb_build_object(
          'orderId', o.id, 'customerId', o.customer_id, 'customerName', c.name, 'city', c.city,
          'placedAt', to_char(o.placed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'totalCents', sum(i.quantity * i.price_cents),
          'items', jsonb_agg(jsonb_build_object('productId', i.product_id, 'name', i.name, 'category', i.category,
                             'quantity', i.quantity, 'lineCents', i.quantity * i.price_cents))) AS payload
      FROM new_orders o JOIN new_items i ON i.order_id = o.id JOIN customers c ON c.id = o.customer_id
      GROUP BY o.id, o.customer_id, o.is_cancelled, o.placed_at, c.name, c.city`);

    await tx.query(`
      INSERT INTO orders (id, customer_id, status, total_cents, placed_at, cancelled_at)
      SELECT id, customer_id, CASE WHEN is_cancelled THEN 'CANCELLED' ELSE 'PLACED' END, total_cents,
             date_trunc('milliseconds', placed_at), CASE WHEN is_cancelled THEN now() END
      FROM new_payloads`);
    await tx.query(`
      INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents)
      SELECT order_id, product_id, quantity, price_cents FROM new_items`);
    await tx.query(`INSERT INTO outbox (type, payload) SELECT 'OrderPlaced', payload FROM new_payloads ORDER BY id`);
    await tx.query(`INSERT INTO outbox (type, payload) SELECT 'OrderCancelled', payload FROM new_payloads WHERE is_cancelled ORDER BY id`);
  });
}
