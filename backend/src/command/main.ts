// COMMAND API: the only service that changes orders.
import { requiredEnv } from "../shared/config.ts";
import { createPool } from "../shared/db.ts";
import { createLogger, dollars } from "../shared/log.ts";
import { reportParams, timed, type ReportName } from "../shared/reports.ts";
import { createServer, listen } from "../shared/server.ts";
import { cancelOrder } from "./cancel-order.ts";
import { directReport, writeSideTotals } from "./direct-reports.ts";
import { RuleError } from "./errors.ts";
import { placeOrder, type PlaceOrder } from "./place-order.ts";

const log = createLogger("command");
const pool = createPool(requiredEnv("WRITE_DB_URL"));
const app = createServer([pool]);

// Simulated traffic is counted and logged as one line, so it does not hide the orders you place by hand.
let simulated = 0;
const summary = setInterval(() => {
  if (simulated > 0) log(`${simulated} simulated commands saved in the last 5 s`);
  simulated = 0;
}, 5000);

function logCommand(isSimulated: boolean, message: string): void {
  if (isSimulated) simulated++;
  else log(message);
}

app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
  if (error instanceof RuleError) log(`Rejected by a business rule: ${error.message}`);
  const status = error.statusCode ?? 500;
  if (status >= 500) log(`ERROR ${error.message}`);
  reply.code(status).send({ error: status >= 500 ? "Something went wrong on the write side" : error.message });
});

const placeOrderBody = {
  type: "object",
  required: ["customerId", "items"],
  properties: {
    customerId: { type: "integer", minimum: 1 },
    items: {
      type: "array", minItems: 1, maxItems: 10,
      items: {
        type: "object",
        required: ["productId", "quantity"],
        properties: { productId: { type: "integer", minimum: 1 }, quantity: { type: "integer", minimum: 1, maximum: 20 } },
      },
    },
  },
};

app.post<{ Body: PlaceOrder }>("/orders", { schema: { body: placeOrderBody } }, async (request, reply) => {
  const result = await placeOrder(pool, request.body);
  logCommand("x-simulated" in request.headers,
    `Order ${result.orderId} placed, ${dollars(result.totalCents)}. Event ${result.eventId} saved in the outbox`);
  return reply.code(201).send(result);
});

const orderIdParams = { type: "object", properties: { id: { type: "integer", minimum: 1 } } };

app.post<{ Params: { id: number } }>("/orders/:id/cancel", { schema: { params: orderIdParams } }, async (request) => {
  const result = await cancelOrder(pool, request.params.id);
  logCommand("x-simulated" in request.headers,
    `Order ${result.orderId} cancelled, -${dollars(result.totalCents)}. Event ${result.eventId} saved in the outbox`);
  return result;
});

// Small reads that belong to the write side: the order form needs live stock, not a copy.
app.get("/catalog", async () => ({
  products: (await pool.query(`SELECT id, name, price_cents AS "priceCents", stock FROM products ORDER BY id DESC LIMIT 12`)).rows,
  customers: (await pool.query("SELECT id, name FROM customers ORDER BY id LIMIT 12")).rows,
}));
app.get("/totals", () => writeSideTotals(pool));

app.get<{ Params: { name: ReportName } }>("/direct-reports/:name", { schema: { params: reportParams } },
  (request) => timed(() => directReport(pool, request.params.name)));

await listen(app, async () => { clearInterval(summary); await pool.end(); });
log("Command API ready. It only talks to the write database");
