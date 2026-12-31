import { fail } from "./errors.js";

export const checkoutTransitions = {
  pending: ["awaiting_payment", "expired", "cancelled"],
  awaiting_payment: ["completed", "expired", "cancelled"],
  // A verified late payment may still complete an expired or cancelled checkout if stock allows.
  expired: ["completed"], cancelled: ["completed"], completed: [],
} as const satisfies Record<string, readonly string[]>;

export const orderTransitions = { confirmed: ["processing", "cancelled"], processing: ["cancelled"], cancelled: [] } as const satisfies Record<string, readonly string[]>;
export const fulfillmentTransitions = { unfulfilled: ["shipped"], shipped: ["delivered"], delivered: [] } as const satisfies Record<string, readonly string[]>;

export function assertTransition(map: Record<string, readonly string[]>, from: string, to: string): void {
  if (!map[from]?.includes(to)) fail("INVALID_STATE_TRANSITION", `Cannot move from ${from} to ${to}`);
}
