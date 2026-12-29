// Row shapes used by BOTH sides, so the dashboard can check that the two answers are equal.

export interface HourRow { hour: Date; orders: number; cancelled: number; revenueCents: number }
export interface ProductRow { productId: number; name: string; category: string; units: number; revenueCents: number }
export interface CustomerRow {
  customerId: number; name: string; city: string;
  orders: number; cancelled: number; spentCents: number; lastOrderAt: Date;
}

export const REPORT_NAMES = ["sales-per-hour", "top-products", "top-customers"] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

export const HOURS_SHOWN = 48;
export const TOP_COUNT = 8;

/** Fastify uses this to reject unknown report names with a 400. */
export const reportParams = {
  type: "object",
  required: ["name"],
  properties: { name: { enum: REPORT_NAMES } },
} as const;

/** Runs a query and measures how long the caller waited for the answer. */
export async function timed<T>(run: () => Promise<T>): Promise<{ rows: T; ms: number }> {
  const start = performance.now();
  const rows = await run();
  return { rows, ms: Number((performance.now() - start).toFixed(2)) };
}
