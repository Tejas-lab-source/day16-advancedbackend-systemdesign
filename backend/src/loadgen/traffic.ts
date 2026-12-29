import { CUSTOMER_COUNT, PRODUCT_COUNT } from "./seed.ts";

const TICK_MS = 100;
const MAX_OPEN_REQUESTS = 50; // if the API slows down, we slow down too instead of piling up
const CANCEL_CHANCE = 0.1;

/** SIMULATED customers. They use the real command API over HTTP, like a real client. */
export class Traffic {
  private readonly commandApi: string;
  private timer: NodeJS.Timeout | null = null;
  private open = 0;
  private owed = 0;
  private counts = { placed: 0, cancelled: 0, failed: 0 };

  constructor(commandApi: string) {
    this.commandApi = commandApi;
  }

  start(ordersPerSecond: number): void {
    this.stop();
    this.timer = setInterval(() => {
      this.owed = Math.min(this.owed + (ordersPerSecond * TICK_MS) / 1000, MAX_OPEN_REQUESTS);
      while (this.owed >= 1 && this.open < MAX_OPEN_REQUESTS) {
        this.owed--;
        void this.oneCustomer();
      }
    }, TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.owed = 0;
  }

  status() {
    return { running: this.timer !== null, openRequests: this.open, ...this.counts };
  }

  private async oneCustomer(): Promise<void> {
    this.open++;
    try {
      const { orderId } = await this.post("/orders", randomOrder());
      this.counts.placed++;
      if (Math.random() < CANCEL_CHANCE) {
        await this.post(`/orders/${orderId}/cancel`, {});
        this.counts.cancelled++;
      }
    } catch {
      this.counts.failed++;
    } finally {
      this.open--;
    }
  }

  private async post(path: string, body: unknown): Promise<{ orderId: number }> {
    const response = await fetch(this.commandApi + path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-simulated": "1" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as { orderId: number };
  }
}

function randomOrder() {
  // Squaring a random number prefers small ids, so some products are more popular.
  const pick = (max: number) => 1 + Math.floor(Math.random() ** 2 * max);
  const productIds = new Set(Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => pick(PRODUCT_COUNT)));
  return {
    customerId: pick(CUSTOMER_COUNT),
    items: [...productIds].map((productId) => ({ productId, quantity: 1 + Math.floor(Math.random() * 3) })),
  };
}
