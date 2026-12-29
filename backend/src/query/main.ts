// QUERY API: only reads, and only from the read database. It never sees the write tables.
import { requiredEnv } from "../shared/config.ts";
import { createPool } from "../shared/db.ts";
import { createLogger } from "../shared/log.ts";
import { reportParams, timed, type ReportName } from "../shared/reports.ts";
import { createServer, listen } from "../shared/server.ts";
import { customerSummary, readReport, readSideTotals, waitForEvent } from "./read-reports.ts";

const log = createLogger("query");
const pool = createPool(requiredEnv("READ_DB_URL"));
const app = createServer([pool]);

app.get<{ Params: { name: ReportName } }>("/reports/:name", { schema: { params: reportParams } },
  (request) => timed(() => readReport(pool, request.params.name)));

app.get("/totals", () => readSideTotals(pool));

const customerSchema = {
  params: { type: "object", properties: { id: { type: "integer", minimum: 1 } } },
  querystring: {
    type: "object",
    properties: { afterEvent: { type: "integer", minimum: 1 }, maxWaitMs: { type: "integer", minimum: 0, maximum: 5000, default: 2000 } },
  },
};

app.get<{ Params: { id: number }; Querystring: { afterEvent?: number; maxWaitMs: number } }>(
  "/customers/:id", { schema: customerSchema }, async (request) => {
    const { afterEvent, maxWaitMs } = request.query;
    const start = performance.now();
    const fresh = afterEvent === undefined || (await waitForEvent(pool, afterEvent, maxWaitMs));
    const waitedMs = Math.round(performance.now() - start);
    if (afterEvent !== undefined) {
      log(fresh ? `Event ${afterEvent} is visible after waiting ${waitedMs} ms`
        : `Event ${afterEvent} is not here after ${waitedMs} ms. Answering with old data, marked as stale`);
    }
    return { customer: await customerSummary(pool, request.params.id), stale: !fresh, waitedMs };
  });

await listen(app, () => pool.end());
log("Query API ready. It only talks to the read database");
