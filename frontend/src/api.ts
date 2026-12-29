import { useEffect, useState } from "react";

export interface Totals { orders: number; cancelled: number; dataAsOf?: string | null }
export interface ProjectorStatus {
  state: "running" | "paused";
  lag: { events: number; seconds: number };
  rebuilding: boolean;
  lastRebuild: { events: number; seconds: number } | null;
}
export interface LoadStatus { running: boolean; ordersPerSecond: number }
export interface Report<Row> { rows: Row[]; ms: number }
export interface HourRow { hour: string; orders: number; cancelled: number; revenueCents: number }
export interface ProductRow { productId: number; name: string; category: string; units: number; revenueCents: number }
export interface CustomerRow { customerId: number; name: string; city: string; orders: number; cancelled: number; spentCents: number }
export interface Catalog {
  products: { id: number; name: string; priceCents: number; stock: number }[];
  customers: { id: number; name: string }[];
}
export interface CommandResult { orderId: number; eventId: number; totalCents: number }
export interface CustomerAnswer { customer: CustomerRow | null; stale: boolean; waitedMs: number }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? `The service does not answer (HTTP ${response.status})`);
  }
  return response.json();
}

export const get = <T,>(path: string) => request<T>(path);
export const post = <T,>(path: string, body: unknown = {}) =>
  request<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Asks again and again. Keeps the last answer when the service is down, and says that it is down. */
export function usePolling<T>(path: string, everyMs = 1000): { data: T | null; down: boolean } {
  const [state, setState] = useState<{ data: T | null; down: boolean }>({ data: null, down: false });
  useEffect(() => {
    let timer: number | undefined;
    let stopped = false;
    const ask = async () => {
      try {
        const data = await get<T>(path);
        if (!stopped) setState({ data, down: false });
      } catch {
        if (!stopped) setState((old) => ({ data: old.data, down: true }));
      }
      if (!stopped) timer = window.setTimeout(ask, everyMs);
    };
    void ask();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [path, everyMs]);
  return state;
}

export const whole = (n: number) => n.toLocaleString("en-US");
export const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
export const shortMoney = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
