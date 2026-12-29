import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { cancelOrder } from "../src/command/cancel-order.ts";
import { placeOrder } from "../src/command/place-order.ts";
import { seedCatalog, seedOrders } from "../src/loadgen/seed.ts";
import { applyEvents } from "../src/projector/apply-events.ts";
import { readNextEvents } from "../src/projector/outbox-reader.ts";
import { Projector } from "../src/projector/projector.ts";
import { customerSummary, waitForEvent } from "../src/query/read-reports.ts";
import { inTransaction } from "../src/shared/db.ts";
import { allDirectReports, allReadReports, catchUp, createTestStore } from "./helpers.ts";

const { writeDb, readDb, projector } = await createTestStore("projection");
const mug = (customerId = 1, quantity = 1) => placeOrder(writeDb, { customerId, items: [{ productId: 1, quantity }] });

beforeEach(async () => {
  await writeDb.query("TRUNCATE orders, order_items, outbox RESTART IDENTITY");
  await projector.deleteReadModel();
  projector.resume();
});

test("the read model gives the same answers as the write tables, with cancelled orders removed", async () => {
  await mug(1, 2);
  await mug(2, 1);
  const wrong = await placeOrder(writeDb, { customerId: 1, items: [{ productId: 2, quantity: 4 }] });
  await cancelOrder(writeDb, wrong.orderId);
  await catchUp(projector);

  const asha = await customerSummary(readDb, 1);
  assert.equal(asha?.spentCents, 2000);
  assert.equal(asha?.orders, 1);
  assert.equal(asha?.cancelled, 1);
  assert.deepEqual(await allReadReports(readDb), await allDirectReports(writeDb));
});

test("IDEMPOTENT: the same events delivered twice change nothing", async () => {
  await mug();
  await cancelOrder(writeDb, (await mug(2)).orderId);
  await catchUp(projector);
  const before = await allReadReports(readDb);

  assert.deepEqual(await projector.redeliver(500), { sent: 3, applied: 0 });
  assert.deepEqual(await allReadReports(readDb), before);
});

test("a duplicate inside one batch, and a cancel before its order, still give the right totals", async () => {
  const { orderId } = await mug();
  await cancelOrder(writeDb, orderId);
  const [placed, cancelled] = await readNextEventsWhenReady(2);
  await inTransaction(readDb, (tx) => applyEvents(tx, [cancelled!, placed!, placed!, cancelled!]));

  const customer = await customerSummary(readDb, 1);
  assert.equal(customer?.orders, 0);
  assert.equal(customer?.cancelled, 1);
  assert.equal(customer?.spentCents, 0);
});

test("FAILURE DEMO: pause, orders still work, lag grows, resume catches up, delete, rebuild", async () => {
  await mug();
  await catchUp(projector);

  projector.pause();
  let lastEvent = 0;
  for (let i = 0; i < 20; i++) lastEvent = (await mug()).eventId; // orders still work
  await projector.processNextBatch(); // a paused projector must do nothing
  assert.equal((await projector.status()).lag.events, 20);
  assert.equal((await customerSummary(readDb, 1))?.orders, 1, "the read side is stale");
  assert.equal(await waitForEvent(readDb, lastEvent, 100), false, "read your own writes must time out");

  projector.resume();
  await catchUp(projector);
  assert.equal((await customerSummary(readDb, 1))?.orders, 21);
  assert.equal(await waitForEvent(readDb, lastEvent, 100), true);

  const before = await allReadReports(readDb);
  await projector.deleteReadModel();
  assert.deepEqual(await allReadReports(readDb), [[], [], []]);
  assert.equal((await projector.status()).lag.events, 21);
  projector.resume();
  await catchUp(projector);
  assert.deepEqual(await allReadReports(readDb), before);
});

test("a crash in the middle of a batch loses nothing and counts nothing twice", async () => {
  await mug();
  const events = await readNextEventsWhenReady(1);
  await assert.rejects(inTransaction(readDb, async (tx) => {
    await applyEvents(tx, events);
    throw new Error("crash before commit");
  }));
  assert.equal(await customerSummary(readDb, 1), null);
  await catchUp(projector);
  assert.equal((await customerSummary(readDb, 1))?.orders, 1);
});

test("a slow transaction that commits late is not skipped", async () => {
  const insert = "INSERT INTO outbox (type, payload) SELECT type, payload FROM outbox LIMIT 1 RETURNING id";
  await mug();
  await catchUp(projector);

  const slow = await writeDb.connect();
  await slow.query("BEGIN");
  const slowId = (await slow.query(insert)).rows[0].id; // gets the smaller id, but is not committed yet
  const fastId = (await writeDb.query(insert)).rows[0].id;
  assert.ok(slowId < fastId);

  await projector.processNextBatch();
  assert.equal(await waitForEvent(readDb, fastId, 0), false, "the newer event waits for the older one");
  await slow.query("COMMIT");
  slow.release();

  await catchUp(projector);
  assert.equal(await waitForEvent(readDb, slowId, 0), true);
  assert.equal(await waitForEvent(readDb, fastId, 0), true);
});

test("two projectors running at the same time do not count anything twice", async () => {
  for (let i = 0; i < 30; i++) await mug();
  const second = new Projector(writeDb, readDb, () => {});
  await Promise.all([catchUp(projector), catchUp(second)]);
  assert.equal((await customerSummary(readDb, 1))?.orders, 30);
});

test("simulated history gives equal reports on both sides", async () => {
  await writeDb.query("TRUNCATE customers, products CASCADE");
  await seedCatalog(writeDb);
  await seedOrders(writeDb, 3000);
  await catchUp(projector);
  const reports = await allReadReports(readDb);
  assert.ok(reports.every((rows) => rows.length > 0));
  assert.deepEqual(reports, await allDirectReports(writeDb));
});

/** Another open transaction on the server can delay new events for a moment, so ask until they are there. */
async function readNextEventsWhenReady(count: number) {
  while (true) {
    const events = await readNextEvents(writeDb, { txId: 0, eventId: 0 }, 100);
    if (events.length >= count) return events;
  }
}
