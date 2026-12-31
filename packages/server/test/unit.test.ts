import { assertTransition, type Coupon, checkoutTransitions, computeTotals, orderTransitions } from "@xevnox/commerce-server";
import { describe, expect, it } from "vitest";

const coupon: Coupon = { type: "percent", value: 10, minSubtotal: 0, maxDiscount: null, expiresAt: null, active: true };
const lines = [{ unitPrice: 1999, quantity: 3 }];

describe("pricing", () => {
  it("applies discount, then tax on the discounted goods, then shipping", () => {
    expect(computeTotals({ lines, coupon, shipping: { price: 500, freeOver: null }, taxBps: 1000 })).toEqual({
      subtotal: 5997,
      discount: 600,
      shipping: 500,
      tax: 540,
      total: 6437,
    });
  });
  it("extracts tax from inclusive prices", () => {
    expect(computeTotals({ lines: [{ unitPrice: 11800, quantity: 1 }], taxBps: 1800, taxInclusive: true })).toMatchObject({
      tax: 1800,
      total: 11800,
    });
  });
  it("never discounts below zero and honours caps", () => {
    expect(computeTotals({ lines, coupon: { ...coupon, type: "fixed", value: 99999 } }).total).toBe(0);
    expect(computeTotals({ lines, coupon: { ...coupon, maxDiscount: 100 } }).discount).toBe(100);
  });
  it("rejects expired and below-minimum coupons", () => {
    expect(() => computeTotals({ lines, coupon: { ...coupon, expiresAt: new Date(0) } })).toThrow("not active");
    expect(() => computeTotals({ lines, coupon: { ...coupon, minSubtotal: 10000 } })).toThrow("minimum");
  });
  it("gives free shipping over the threshold", () => {
    expect(computeTotals({ lines, shipping: { price: 500, freeOver: 5000 } }).shipping).toBe(0);
  });
});
describe("state machines", () => {
  it("blocks invalid transitions", () => {
    expect(() => assertTransition(checkoutTransitions, "completed", "expired")).toThrow();
    expect(() => assertTransition(checkoutTransitions, "pending", "completed")).toThrow();
    expect(() => assertTransition(orderTransitions, "cancelled", "processing")).toThrow();
  });
});
