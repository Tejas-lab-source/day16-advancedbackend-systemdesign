// The failure demo in one command, using the running system. It fails loudly if anything is wrong.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import type { Status } from "../src/projector/projector.ts";
import { REPORT_NAMES } from "../src/shared/reports.ts";
import { get, post } from "./api.ts";

interface Totals { orders: number; cancelled: number }
const step = (text: string) => console.log(`\n[CQRS] [demo] ${text}`);
const status = () => get<Status>("/projector/status");

async function show(): Promise<{ write: number; read: number; lag: number }> {
  const [write, read, { lag }] = await Promise.all([get<Totals>("/command-api/totals"), get<Totals>("/query-api/totals"), status()]);
  console.log(`  write side: ${write.orders} orders | read side: ${read.orders} orders | lag: ${lag.events} events, ${lag.seconds.toFixed(1)} s`);
  return { write: write.orders, read: read.orders, lag: lag.events };
}

async function waitUntilCaughtUp(): Promise<void> {
  const deadline = Date.now() + 180_000;
  for (let i = 0; ; i++) {
    const { lag } = await status();
    if (lag.events === 0) return;
    if (Date.now() > deadline) throw new Error("The projector did not catch up in 3 minutes");
    if (i % 10 === 0) console.log(`  ${lag.events} events to go`);
    await sleep(200);
  }
}

async function checkSameAnswers(): Promise<void> {
  for (const name of REPORT_NAMES) {
    const direct = await get<{ rows: unknown }>(`/command-api/direct-reports/${name}`);
    const ready = await get<{ rows: unknown }>(`/query-api/reports/${name}`);
    assert.deepEqual(ready.rows, direct.rows, `${name} is different on the two sides`);
  }
  console.log("  all three reports are identical on both sides");
}

step("0. Start from a clean state: no live traffic, projector running, no lag");
await post("/loadgen/stop");
while ((await get<{ openRequests: number }>("/loadgen/status")).openRequests > 0) await sleep(100);
await post("/projector/resume");
await waitUntilCaughtUp();
const start = await show();

step("1. PAUSE the projector, then place 100 orders and cancel 10 of them");
await post("/projector/pause");
for (let i = 1; i <= 100; i++) {
  const { orderId } = await post<{ orderId: number }>("/command-api/orders", { customerId: i, items: [{ productId: i, quantity: 1 }] });
  if (i % 10 === 0) await post(`/command-api/orders/${orderId}/cancel`);
}
const paused = await show();
assert.equal(paused.write, start.write + 90, "orders must still work");
assert.equal(paused.read, start.read, "the read side must be stale");
assert.equal(paused.lag, 110);

step("2. RESUME: the read side catches up");
await post("/projector/resume");
await waitUntilCaughtUp();
const resumed = await show();
assert.equal(resumed.read, resumed.write);
await checkSameAnswers();

step("3. Deliver 500 old events AGAIN: nothing may change");
const again = await post<{ sent: number; applied: number }>("/projector/redeliver");
console.log(`  sent ${again.sent}, applied ${again.applied}`);
assert.equal(again.applied, 0);
await checkSameAnswers();

step("4. DELETE the read model");
await post("/projector/delete-read-model");
const deleted = await show();
assert.equal(deleted.read, 0);
assert.equal(deleted.write, resumed.write, "the write side must not be touched");

step("5. REBUILD it from the events");
await post("/projector/resume");
await waitUntilCaughtUp();
await show();
await checkSameAnswers();
const { lastRebuild } = await status();
console.log(`  rebuilt from ${lastRebuild?.events} events in ${lastRebuild?.seconds} s`);

step("PASSED. Every step behaved as expected");
