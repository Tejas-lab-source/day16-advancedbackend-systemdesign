import type { Client } from "../shared/db.ts";
import type { EventType, OrderFacts } from "../shared/events.ts";

/** Must be called inside the same transaction that changes the order. */
export async function addToOutbox(tx: Client, type: EventType, payload: OrderFacts): Promise<number> {
  const { rows } = await tx.query("INSERT INTO outbox (type, payload) VALUES ($1, $2) RETURNING id", [type, payload]);
  return rows[0].id;
}
