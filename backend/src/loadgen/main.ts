// LOAD GENERATOR: fills the store with simulated history, then simulates live customers.
import { numberEnv, requiredEnv } from "../shared/config.ts";
import { createPool } from "../shared/db.ts";
import { createLogger } from "../shared/log.ts";
import { createServer, listen } from "../shared/server.ts";
import { seedCatalog, seedOrders } from "./seed.ts";
import { Traffic } from "./traffic.ts";

const log = createLogger("loadgen");
const pool = createPool(requiredEnv("WRITE_DB_URL"));
const traffic = new Traffic(requiredEnv("COMMAND_API_URL"));
const ordersPerSecond = numberEnv("ORDERS_PER_SECOND", 40);
const seedTotal = numberEnv("SEED_ORDERS", 200_000);

const { rowCount: hasCustomers } = await pool.query("SELECT 1 FROM customers LIMIT 1");
if (!hasCustomers) await seedCatalog(pool);

// Count first: if the seed was interrupted last time, this continues it.
const existing = (await pool.query("SELECT count(*) AS n FROM orders")).rows[0].n;
if (existing < seedTotal) {
  log(`Creating ${seedTotal - existing} SIMULATED past orders...`);
  await seedOrders(pool, seedTotal - existing, (done) => log(`${done} simulated orders created`));
}

const app = createServer([pool]);
app.get("/status", async () => ({ ...traffic.status(), ordersPerSecond }));
app.post("/start", async () => {
  traffic.start(ordersPerSecond);
  log(`Simulated customers started: about ${ordersPerSecond} orders per second`);
  return traffic.status();
});
app.post("/stop", async () => {
  traffic.stop();
  log("Simulated customers stopped");
  return traffic.status();
});

await listen(app, async () => { traffic.stop(); await pool.end(); });
log("Load generator ready");
