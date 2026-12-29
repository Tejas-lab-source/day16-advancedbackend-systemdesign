import { readFile } from "node:fs/promises";
import { after } from "node:test";
import { createPool, type Pool } from "../src/shared/db.ts";
import { REPORT_NAMES } from "../src/shared/reports.ts";
import { directReport } from "../src/command/direct-reports.ts";
import { Projector } from "../src/projector/projector.ts";
import { readReport } from "../src/query/read-reports.ts";

const serverUrl = process.env.TEST_DB_URL ?? "postgres://postgres:test@localhost:5432/postgres";

/** Each test file gets its own two empty databases on a real PostgreSQL server. */
export async function createTestStore(prefix: string) {
  const admin = createPool(serverUrl);
  const open = async (side: "write" | "read"): Promise<Pool> => {
    const name = `${prefix}_${side}`;
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
    const url = new URL(serverUrl);
    url.pathname = `/${name}`;
    const pool = createPool(url.href);
    await pool.query(await readFile(new URL(`../sql/${side}-schema.sql`, import.meta.url), "utf8"));
    return pool;
  };
  const writeDb = await open("write");
  const readDb = await open("read");
  after(async () => {
    await writeDb.end();
    await readDb.end();
    await admin.end();
  });

  await writeDb.query("INSERT INTO customers VALUES (1, 'Asha', 'Mumbai'), (2, 'Ben', 'London')");
  await writeDb.query(`INSERT INTO products VALUES
    (1, 'Mug', 'Kitchen', 1000, 100000), (2, 'Lamp', 'Home', 2500, 100000), (3, 'Poster', 'Home', 4900, 3)`);
  return { writeDb, readDb, projector: new Projector(writeDb, readDb, () => {}) };
}

/** Runs the projector until nothing is waiting. */
export async function catchUp(projector: Projector): Promise<void> {
  const deadline = Date.now() + 20_000;
  while ((await projector.status()).lag.events > 0) {
    if (Date.now() > deadline) throw new Error("The projector did not catch up");
    await projector.processNextBatch();
  }
}

export async function allReadReports(readDb: Pool) {
  return Promise.all(REPORT_NAMES.map((name) => readReport(readDb, name)));
}

export async function allDirectReports(writeDb: Pool) {
  return Promise.all(REPORT_NAMES.map((name) => directReport(writeDb, name)));
}
