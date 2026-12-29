import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelOrder } from "../src/command/cancel-order.ts";
import { placeOrder } from "../src/command/place-order.ts";
import { createTestStore } from "./helpers.ts";

const { writeDb } = await createTestStore("commands");
const count = async (table: string) => (await writeDb.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n;
const stock = async (id: number) => (await writeDb.query("SELECT stock FROM products WHERE id = $1", [id])).rows[0].stock;

test("placing an order saves the order, lowers the stock and adds one event", async () => {
  const before = await stock(1);
  const result = await placeOrder(writeDb, { customerId: 1, items: [{ productId: 2, quantity: 1 }, { productId: 1, quantity: 3 }] });

  assert.equal(result.totalCents, 5500);
  assert.equal(await stock(1), before - 3);
  const event = (await writeDb.query("SELECT type, payload FROM outbox WHERE id = $1", [result.eventId])).rows[0];
  assert.equal(event.type, "OrderPlaced");
  assert.equal(event.payload.orderId, result.orderId);
  assert.equal(event.payload.items.length, 2);
});

test("a rejected order leaves nothing behind: no order, no event, no stock change", async () => {
  const before = [await count("orders"), await count("outbox"), await stock(1)];
  await assert.rejects(
    placeOrder(writeDb, { customerId: 1, items: [{ productId: 1, quantity: 1 }, { productId: 3, quantity: 4 }] }),
    /Not enough stock/,
  );
  assert.deepEqual([await count("orders"), await count("outbox"), await stock(1)], before);
});

test("ten buyers fight for three posters: exactly three win", async () => {
  const buy = () => placeOrder(writeDb, { customerId: 2, items: [{ productId: 3, quantity: 1 }] });
  const results = await Promise.allSettled(Array.from({ length: 10 }, buy));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
  assert.equal(await stock(3), 0);
});

test("an order can be cancelled only once, even when two cancels run together", async () => {
  const before = await stock(1);
  const { orderId } = await placeOrder(writeDb, { customerId: 1, items: [{ productId: 1, quantity: 5 }] });
  const results = await Promise.allSettled([cancelOrder(writeDb, orderId), cancelOrder(writeDb, orderId)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await stock(1), before);
  const events = await writeDb.query("SELECT 1 FROM outbox WHERE type = 'OrderCancelled' AND payload->>'orderId' = $1", [String(orderId)]);
  assert.equal(events.rowCount, 1);
});

test("an old order cannot be cancelled", async () => {
  const { orderId } = await placeOrder(writeDb, { customerId: 1, items: [{ productId: 1, quantity: 1 }] });
  await writeDb.query("UPDATE orders SET placed_at = now() - interval '25 hours' WHERE id = $1", [orderId]);
  await assert.rejects(cancelOrder(writeDb, orderId), /older than 24 hours/);
});
