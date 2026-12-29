import Fastify, { type FastifyInstance } from "fastify";
import type { Pool } from "./db.ts";

/** A small Fastify server with a health check that also proves the databases answer. */
export function createServer(pools: Pool[]): FastifyInstance {
  const app = Fastify();
  app.get("/health", async () => {
    await Promise.all(pools.map((pool) => pool.query("SELECT 1")));
    return { status: "ok" };
  });
  return app;
}

export async function listen(app: FastifyInstance, onStop: () => Promise<unknown>): Promise<void> {
  const port = Number(process.env.PORT ?? 3000);
  await app.listen({ port, host: "0.0.0.0" });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, async () => {
      await app.close();
      await onStop();
      process.exit(0);
    });
  }
}
