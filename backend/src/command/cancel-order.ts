import { inTransaction, type Pool } from "../shared/db.ts";
import type { OrderedItem } from "../shared/events.ts";
import { RuleError } from "./errors.ts";
import { addToOutbox } from "./outbox.ts";
import type { CommandResult } from "./place-order.ts";

export const CANCEL_WINDOW_HOURS = 24;

export function cancelOrder(pool: Pool, orderId: number): Promise<CommandResult> {
  return inTransaction(pool, async (tx) => {
    // FOR UPDATE locks the row: a second cancel waits here, then sees status CANCELLED and is refused.
    const order = (await tx.query(
      `SELECT o.customer_id, o.status, o.total_cents, o.placed_at, c.name, c.city,
              o.placed_at < now() - make_interval(hours => $2) AS too_late
       FROM orders o JOIN customers c ON c.id = o.customer_id
       WHERE o.id = $1 FOR UPDATE OF o`,
      [orderId, CANCEL_WINDOW_HOURS],
    )).rows[0];
    if (!order) throw new RuleError(`Order ${orderId} does not exist`, 404);
    if (order.status === "CANCELLED") throw new RuleError(`Order ${orderId} is already cancelled`);
    if (order.too_late) throw new RuleError(`Order ${orderId} is older than ${CANCEL_WINDOW_HOURS} hours`);

    await tx.query("UPDATE orders SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1", [orderId]);

    const items: OrderedItem[] = (await tx.query(
      `SELECT p.id AS "productId", p.name, p.category, i.quantity, i.quantity * i.unit_price_cents AS "lineCents"
       FROM order_items i JOIN products p ON p.id = i.product_id
       WHERE i.order_id = $1 ORDER BY p.id`,
      [orderId],
    )).rows;
    for (const item of items) {
      await tx.query("UPDATE products SET stock = stock + $2 WHERE id = $1", [item.productId, item.quantity]);
    }

    const eventId = await addToOutbox(tx, "OrderCancelled", {
      orderId,
      customerId: order.customer_id,
      customerName: order.name,
      city: order.city,
      placedAt: order.placed_at.toISOString(),
      totalCents: order.total_cents,
      items,
    });
    return { orderId, eventId, totalCents: order.total_cents };
  });
}
