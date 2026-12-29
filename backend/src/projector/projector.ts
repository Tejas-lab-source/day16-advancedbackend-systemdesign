import { inTransaction, type Client, type Pool } from "../shared/db.ts";
import { applyEvents } from "./apply-events.ts";
import { measureLag, readNextEvents, readOldEvents, type Lag, type Position } from "./outbox-reader.ts";

export const BATCH_SIZE = 500;

export interface Status {
  state: "running" | "paused";
  lag: Lag;
  rebuilding: boolean;
  lastRebuild: { events: number; seconds: number } | null;
}

/** Copies changes from the outbox to the read model, one batch at a time. */
export class Projector {
  private readonly writeDb: Pool;
  private readonly readDb: Pool;
  private readonly log: (message: string) => void;
  private paused = false;
  private rebuild: { startedAt: number | null; events: number } | null = null;
  private lastRebuild: Status["lastRebuild"] = null;

  constructor(writeDb: Pool, readDb: Pool, log: (message: string) => void) {
    this.writeDb = writeDb;
    this.readDb = readDb;
    this.log = log;
  }

  /** Reads and applies the next batch. Returns how many events it read; 0 means nothing to do. */
  processNextBatch(): Promise<number> {
    return inTransaction(this.readDb, async (tx) => {
      // The lock lets only one projector work at a time, even if two are started by mistake.
      const bookmark = await readBookmark(tx, "FOR UPDATE");
      // Checked after the lock, so no batch can sneak in behind a pause or a delete.
      if (this.paused) return 0;

      const events = await readNextEvents(this.writeDb, bookmark, BATCH_SIZE);
      const last = events.at(-1);
      if (last) {
        await applyEvents(tx, events);
        // Views and bookmark are saved together. A crash before COMMIT undoes both, and the batch runs again.
        await tx.query("UPDATE checkpoint SET last_tx_id = $1, last_event_id = $2, last_event_at = $3",
          [last.txId, last.id, last.createdAt]);
      }
      return events.length;
    }).then((count) => {
      this.trackRebuild(count);
      return count;
    });
  }

  pause(): void {
    this.paused = true;
    this.log("PAUSED. Orders still work, but the charts will now become stale");
  }

  resume(): void {
    this.paused = false;
    if (this.rebuild) this.rebuild.startedAt = performance.now();
    this.log(this.rebuild ? "REBUILD started: reading every event again from the first one" : "RESUMED. Catching up from the bookmark");
  }

  /** Deletes the whole read model and moves the bookmark to the start. Stays paused so you can see it empty. */
  async deleteReadModel(): Promise<void> {
    this.paused = true;
    await inTransaction(this.readDb, async (tx) => {
      await readBookmark(tx, "FOR UPDATE");
      await tx.query("TRUNCATE sales_per_hour, product_sales, customer_summary, processed_events");
      await tx.query("UPDATE checkpoint SET last_tx_id = 0, last_event_id = 0, last_event_at = NULL");
    });
    this.rebuild = { startedAt: null, events: 0 };
    this.log("READ MODEL DELETED. The write side still has every order");
  }

  /** Sends old events a second time, like a message broker sometimes does. Nothing should change. */
  redeliver(count: number): Promise<{ sent: number; applied: number }> {
    return inTransaction(this.readDb, async (tx) => {
      const events = await readOldEvents(this.writeDb, await readBookmark(tx, "FOR UPDATE"), count);
      const applied = await applyEvents(tx, events);
      this.log(`${events.length} old events delivered again: ${applied} applied, ${events.length - applied} skipped as duplicates`);
      return { sent: events.length, applied };
    });
  }

  async status(): Promise<Status> {
    return {
      state: this.paused ? "paused" : "running",
      lag: await measureLag(this.writeDb, await readBookmark(this.readDb)),
      rebuilding: this.rebuild !== null,
      lastRebuild: this.lastRebuild,
    };
  }

  private trackRebuild(count: number): void {
    if (!this.rebuild?.startedAt || this.paused) return;
    this.rebuild.events += count;
    if (count === BATCH_SIZE) return; // a full batch means there is probably more
    const seconds = Number(((performance.now() - this.rebuild.startedAt) / 1000).toFixed(1));
    this.lastRebuild = { events: this.rebuild.events, seconds };
    this.rebuild = null;
    this.log(`REBUILD finished: ${this.lastRebuild.events} events in ${seconds} s`);
  }
}

async function readBookmark(db: Pool | Client, lock: "" | "FOR UPDATE" = ""): Promise<Position> {
  const { rows } = await db.query(`SELECT last_tx_id AS "txId", last_event_id AS "eventId" FROM checkpoint ${lock}`);
  return rows[0];
}
