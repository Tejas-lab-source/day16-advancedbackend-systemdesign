import type { Pool } from "../shared/db.ts";
import type { StoreEvent } from "../shared/events.ts";

/** A place in the outbox: "I have read everything up to here". */
export interface Position { txId: number; eventId: number }
export type OutboxRow = StoreEvent & { txId: number; createdAt: Date };

/**
 * Why not simply "WHERE id > last_id"? Ids are handed out BEFORE commit.
 * Order A can get id 10 and order B id 11, but B may commit first. We would read 11,
 * move the bookmark to 11, and never see 10. That event would be lost forever.
 *
 * So we order by transaction, and we read only transactions older than every one
 * that is still open (pg_snapshot_xmin). Nothing can appear behind the bookmark any more.
 */
export async function readNextEvents(writeDb: Pool, after: Position, limit: number): Promise<OutboxRow[]> {
  const { rows } = await writeDb.query(
    `SELECT id, tx_id::text::bigint AS "txId", type, payload, created_at AS "createdAt"
     FROM outbox
     WHERE (tx_id, id) > ($1::text::xid8, $2::bigint)
       AND tx_id < pg_snapshot_xmin(pg_current_snapshot())
     ORDER BY tx_id, id
     LIMIT $3`,
    [String(after.txId), after.eventId, limit],
  );
  return rows;
}

export interface Lag { events: number; seconds: number }

/** Projection lag: how many events are waiting, and how old the oldest waiting one is. */
export async function measureLag(writeDb: Pool, after: Position): Promise<Lag> {
  const { rows } = await writeDb.query(
    `WITH waiting AS NOT MATERIALIZED (
       SELECT tx_id, id, created_at FROM outbox WHERE (tx_id, id) > ($1::text::xid8, $2::bigint)
     )
     SELECT (SELECT count(*) FROM waiting) AS events,
            coalesce(extract(epoch FROM clock_timestamp() -
              (SELECT created_at FROM waiting ORDER BY tx_id, id LIMIT 1)), 0)::float8 AS seconds`,
    [String(after.txId), after.eventId],
  );
  return rows[0];
}

/** Events the projector has already read. Used to simulate a broker that delivers twice. */
export async function readOldEvents(writeDb: Pool, upTo: Position, count: number): Promise<StoreEvent[]> {
  const { rows } = await writeDb.query(
    `SELECT id, type, payload FROM outbox
     WHERE (tx_id, id) <= ($1::text::xid8, $2::bigint)
     ORDER BY tx_id DESC, id DESC LIMIT $3`,
    [String(upTo.txId), upTo.eventId, count],
  );
  return rows;
}
