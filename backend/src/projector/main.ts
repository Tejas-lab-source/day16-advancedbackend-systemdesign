// PROJECTOR: the worker between the two sides. It reads events and updates the read model.
import { setTimeout as sleep } from "node:timers/promises";
import { requiredEnv } from "../shared/config.ts";
import { createPool } from "../shared/db.ts";
import { createLogger } from "../shared/log.ts";
import { createServer, listen } from "../shared/server.ts";
import { Projector } from "./projector.ts";

const log = createLogger("projector");
const writeDb = createPool(requiredEnv("WRITE_DB_URL"));
const readDb = createPool(requiredEnv("READ_DB_URL"));
const projector = new Projector(writeDb, readDb, log);
const app = createServer([writeDb, readDb]);

app.get("/status", () => projector.status());
app.post("/pause", async () => { projector.pause(); return projector.status(); });
app.post("/resume", async () => { projector.resume(); return projector.status(); });
app.post("/delete-read-model", async () => { await projector.deleteReadModel(); return projector.status(); });
app.post("/redeliver", () => projector.redeliver(500));

let stopping = false;
let applied = 0;

async function work(): Promise<void> {
  while (!stopping) {
    try {
      const count = await projector.processNextBatch();
      applied += count;
      if (count === 0) await sleep(100); // nothing to do, so ask again soon
    } catch (error) {
      // The batch was rolled back, so trying again is safe.
      log(`Batch failed, trying again in 1 s: ${(error as Error).message}`);
      await sleep(1000);
    }
  }
}

async function report(): Promise<void> {
  while (!stopping) {
    await sleep(2000);
    try {
      const { state, lag } = await projector.status();
      if (applied > 0) log(`${applied} events applied to the read model, ${lag.events} still waiting`);
      else if (state === "paused") log(`Paused: ${lag.events} events waiting, read side is ${lag.seconds.toFixed(1)} s behind`);
      applied = 0;
    } catch { /* work() already logs database problems */ }
  }
}

await listen(app, async () => { stopping = true; await working; await writeDb.end(); await readDb.end(); });
log("Projector ready. It reads the outbox and updates the read model");
const working = work();
void report();
