import { fail } from "./errors.js";

type Transitions = Record<string, readonly string[]>;
export const checkoutTransitions = {
  pending: ["awaiting_payment", "expired", "cancelled"],
  awaiting_payment: ["completed", "expired", "cancelled"],
  // A verified late payment may still complete an expired or cancelled checkout if stock and gift cards allow.
  expired: ["completed"],
  cancelled: ["completed"],
  completed: [],
} as const satisfies Transitions;

// "authorized" is a gift card whose amount is set aside. What the provider says wins, so a payment we had given up on can still succeed.
// Nothing leaves "succeeded": money that goes back is a refund or a chargeback, recorded on its own.
export const paymentTransitions = {
  pending: ["succeeded", "failed", "cancelled"],
  authorized: ["succeeded", "cancelled"],
  failed: ["succeeded"],
  cancelled: ["succeeded", "authorized"],
  succeeded: [],
} as const satisfies Transitions;

// "cancelling" means a refund is running: nothing can ship, and the order only becomes cancelled once the money is really on its way back.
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
export const returnTransitions = {
  requested: ["approved", "rejected", "cancelled"],
  approved: ["received", "cancelled"],
  received: ["refunded"],
  rejected: [],
  cancelled: [],
  refunded: [],
} as const satisfies Transitions;
export const giftCardTransitions = {
  inactive: ["active", "cancelled"],
  active: ["disabled", "cancelled"],
  disabled: ["active", "cancelled"],
  cancelled: [],
} as const satisfies Transitions;

export const canTransition = (map: Transitions, from: string, to: string): boolean => map[from]?.includes(to) ?? false;
export function assertTransition(map: Transitions, from: string, to: string): void {
  if (!canTransition(map, from, to)) fail("INVALID_STATE_TRANSITION", `Cannot move from ${from} to ${to}`);
}
