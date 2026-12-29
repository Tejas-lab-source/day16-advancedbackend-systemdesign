import pg from "pg";

// PostgreSQL BIGINT (type 20) arrives as text by default.
// Our ids and cent amounts are far below 2^53, so plain numbers are safe and simpler.
pg.types.setTypeParser(20, Number);

export type Pool = pg.Pool;
export type Client = pg.PoolClient;

export function createPool(connectionString: string): Pool {
  const pool = new pg.Pool({ connectionString, max: 10, options: "-c timezone=UTC" });
  // Without this listener, a database restart would crash the whole service.
  pool.on("error", (error) => console.error(`[CQRS] [db] idle connection lost: ${error.message}`));
  return pool;
}

/** Runs `work` in one transaction: everything is saved, or nothing is. */
export async function inTransaction<T>(pool: Pool, work: (client: Client) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (error) {
    // If even ROLLBACK fails the connection is broken, so throw it away.
    const rolledBack = await client.query("ROLLBACK").then(() => true, () => false);
    client.release(!rolledBack);
    throw error;
  }
}
