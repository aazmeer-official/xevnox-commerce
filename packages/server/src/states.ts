import { fail } from "./errors.js";

type Transitions = Record<string, readonly string[]>;
export const checkoutTransitions = {
  pending: ["awaiting_payment", "expired", "cancelled"],
  awaiting_payment: ["completed", "expired", "cancelled"],
  // A verified late payment may still complete an expired or cancelled checkout if stock allows.
  expired: ["completed"],
  cancelled: ["completed"],
  completed: [],
} as const satisfies Transitions;

// "cancelling" means a refund is running: nothing can ship, and the order only becomes cancelled once the refund is accepted.
export const orderTransitions = {
  confirmed: ["processing", "cancelling"],
  processing: ["cancelling"],
  cancelling: ["cancelled", "confirmed", "processing"],
  cancelled: [],
} as const satisfies Transitions;
export const fulfillmentTransitions = { unfulfilled: ["shipped"], shipped: ["delivered"], delivered: [] } as const satisfies Transitions;
export const shipmentTransitions = {
  shipped: ["in_transit", "delivered", "returned"],
  in_transit: ["delivered", "returned"],
  delivered: ["returned"],
  returned: [],
} as const satisfies Transitions;
// Providers may report a refund as failed after first reporting success. Nothing ever goes back to pending.
export const refundTransitions = { pending: ["succeeded", "failed"], succeeded: ["failed"], failed: [] } as const satisfies Transitions;

export const canTransition = (map: Transitions, from: string, to: string): boolean => map[from]?.includes(to) ?? false;
export function assertTransition(map: Transitions, from: string, to: string): void {
  if (!canTransition(map, from, to)) fail("INVALID_STATE_TRANSITION", `Cannot move from ${from} to ${to}`);
}
