// The contract between the write side and the read side.

export interface OrderedItem {
  productId: number;
  name: string;
  category: string;
  quantity: number;
  lineCents: number;
}

/**
 * Both events carry the full order. So the projector never has to ask the write side
 * "what was in order 42?", and a cancel can be subtracted without looking anything up.
 */
export interface OrderFacts {
  orderId: number;
  customerId: number;
  customerName: string;
  city: string;
  placedAt: string;
  totalCents: number;
  items: OrderedItem[];
}

export type EventType = "OrderPlaced" | "OrderCancelled";

export interface StoreEvent {
  id: number;
  type: EventType;
  payload: OrderFacts;
}
