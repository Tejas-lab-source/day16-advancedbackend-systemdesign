// Place one order by hand, then try to read it back: "read your own writes".
import { useState } from "react";
import { errorText, get, money, post, usePolling, whole, type Catalog, type CommandResult, type CustomerAnswer } from "./api";
import { Badge } from "./Badge";

const MAX_WAIT_MS = 2000;

export function OrderPanel() {
  const { data: catalog } = usePolling<Catalog>("command-api/catalog", 2000);
  const [customerId, setCustomerId] = useState(1);
  const [productId, setProductId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [lastOrder, setLastOrder] = useState<{ orderId: number; customerId: number } | null>(null);
  const [write, setWrite] = useState<{ ok: boolean; text: string } | null>(null);
  const [read, setRead] = useState<CustomerAnswer | "waiting" | null>(null);
  const [busy, setBusy] = useState(false);
  // The first product is the limited one. Start with the next, so a first click works.
  const selectedProduct = productId ?? catalog?.products[1]?.id;

  async function run(command: () => Promise<CommandResult>, customer: number, done: (r: CommandResult) => string) {
    setBusy(true);
    setRead(null);
    try {
      const result = await command();
      setWrite({ ok: true, text: done(result) });
      setRead("waiting");
      // We pass the event id, so the query API can wait until the read side has seen OUR change.
      setRead(await get<CustomerAnswer>(`query-api/customers/${customer}?afterEvent=${result.eventId}&maxWaitMs=${MAX_WAIT_MS}`));
    } catch (error) {
      setRead(null);
      setWrite({ ok: false, text: errorText(error) });
    }
    setBusy(false);
  }

  const place = () => run(() => post("command-api/orders", { customerId, items: [{ productId: selectedProduct, quantity }] }), customerId, (r) => {
    setLastOrder({ orderId: r.orderId, customerId });
    return `Order ${r.orderId} saved, ${money(r.totalCents)}`;
  });
  const cancel = () => lastOrder && run(() => post(`command-api/orders/${lastOrder.orderId}/cancel`), lastOrder.customerId, (r) => {
    setLastOrder(null);
    return `Order ${r.orderId} cancelled`;
  });

  return (
    <div className="card">
      <h2>Place an order, then read it back</h2>
      <div className="form">
        <select aria-label="Customer" value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
          {catalog?.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Product" value={selectedProduct} onChange={(e) => setProductId(Number(e.target.value))}>
          {catalog?.products.map((p) => <option key={p.id} value={p.id}>{p.name}, {money(p.priceCents)}</option>)}
        </select>
        <input aria-label="Quantity" type="number" min={1} max={20} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />
      </div>
      <div className="buttons">
        <button className="primary" disabled={busy || !catalog} onClick={place}>Place order</button>
        <button disabled={busy || !lastOrder} onClick={cancel}>Cancel that order</button>
      </div>
      <div className="answers" aria-live="polite">
        {write && <p><Badge tone={write.ok ? "good" : "critical"}>Write side</Badge> {write.text}</p>}
        {read === "waiting" && <p className="label">Read side: waiting for the projection…</p>}
        {read && read !== "waiting" && (
          <p>
            <Badge tone={read.stale ? "warning" : "good"}>Read side</Badge>{" "}
            {read.customer ? `${read.customer.name} has ${whole(read.customer.orders)} orders. ` : "No data for this customer. "}
            {read.stale ? `Still old after ${read.waitedMs} ms.` : `Visible after ${read.waitedMs} ms.`}
          </p>
        )}
      </div>
    </div>
  );
}
