import { inTransaction, type Client, type Pool } from "../shared/db.ts";
import type { OrderedItem } from "../shared/events.ts";
import { RuleError } from "./errors.ts";
import { addToOutbox } from "./outbox.ts";

export interface PlaceOrder {
  customerId: number;
  items: { productId: number; quantity: number }[];
}

export interface CommandResult {
  orderId: number;
  eventId: number; // the caller can ask the read side to wait for this event
  totalCents: number;
}

export function placeOrder(pool: Pool, command: PlaceOrder): Promise<CommandResult> {
  const productIds = command.items.map((item) => item.productId);
  if (productIds.length === 0) throw new RuleError("An order needs at least one product");
  if (new Set(productIds).size !== productIds.length) throw new RuleError("The same product is listed twice");

  return inTransaction(pool, async (tx) => {
    const customer = (await tx.query("SELECT name, city FROM customers WHERE id = $1", [command.customerId])).rows[0];
    if (!customer) throw new RuleError(`Customer ${command.customerId} does not exist`, 404);

    // Always lock products in the same order, so two orders can never wait for each other (deadlock).
    const wanted = [...command.items].sort((a, b) => a.productId - b.productId);
    const items: OrderedItem[] = [];
    for (const { productId, quantity } of wanted) items.push(await takeFromStock(tx, productId, quantity));
    const totalCents = items.reduce((sum, item) => sum + item.lineCents, 0);

    const order = (await tx.query(
      `INSERT INTO orders (customer_id, status, total_cents) VALUES ($1, 'PLACED', $2) RETURNING id, placed_at`,
      [command.customerId, totalCents],
    )).rows[0];
    await tx.query(
      `INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents)
       SELECT $1, * FROM unnest($2::bigint[], $3::int[], $4::bigint[])`,
      [order.id, items.map((i) => i.productId), items.map((i) => i.quantity), items.map((i) => i.lineCents / i.quantity)],
    );

    const eventId = await addToOutbox(tx, "OrderPlaced", {
      orderId: order.id,
      customerId: command.customerId,
      customerName: customer.name,
      city: customer.city,
      placedAt: order.placed_at.toISOString(),
      totalCents,
      items,
    });
    return { orderId: order.id, eventId, totalCents };
  });
}

/** Checks and lowers the stock in one statement, so two buyers cannot both take the last item. */
async function takeFromStock(tx: Client, productId: number, quantity: number): Promise<OrderedItem> {
  const taken = (await tx.query(
    `UPDATE products SET stock = stock - $2 WHERE id = $1 AND stock >= $2 RETURNING name, category, price_cents`,
    [productId, quantity],
  )).rows[0];
  if (taken) {
    return { productId, name: taken.name, category: taken.category, quantity, lineCents: taken.price_cents * quantity };
  }
  const product = (await tx.query("SELECT name, stock FROM products WHERE id = $1", [productId])).rows[0];
  if (!product) throw new RuleError(`Product ${productId} does not exist`, 404);
  throw new RuleError(`Not enough stock: "${product.name}" has ${product.stock} left, you asked for ${quantity}`);
}
