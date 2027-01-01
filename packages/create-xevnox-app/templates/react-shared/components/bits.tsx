"use client";
import { useId } from "react";
import { type CommerceError, formatMoney, useStore } from "./commerce";

export const Problem = ({ error }: { error: CommerceError | undefined }) => (error ? <p role="alert">{error.message}</p> : null);
/** All fields of a form as text, without the empty ones. */
export const read = (form: HTMLFormElement): Record<string, string> =>
  Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim()] as const).filter(([, v]) => v));
export function Field({ label, ...input }: { label: string } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <label htmlFor={id}>
      {label}
      <input id={id} required {...input} />
    </label>
  );
}
/** Amounts are whole numbers in the smallest unit of the currency. */
export function useMoney() {
  const { info } = useStore();
  return (amount: number) => (info ? formatMoney(amount, info.currency) : "");
}
export const day = (v: string) => new Date(v).toLocaleDateString(undefined, { dateStyle: "long" });
