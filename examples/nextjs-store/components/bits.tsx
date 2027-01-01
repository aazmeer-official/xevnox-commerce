"use client";
import type { CommerceError } from "@xevnox/commerce-next";
import { useRef } from "react";

export const Problem = ({ error }: { error: CommerceError | undefined }) =>
  error ? (
    <p className="problem" role="alert">
      {error.message}
    </p>
  ) : null;

/** Five woven squares. The number is always there as text. */
export function Stars({ value, count }: { value: number; count?: number }) {
  return (
    <span className="stars">
      <span aria-hidden="true" style={{ "--filled": `${(value / 5) * 100}%` } as React.CSSProperties} />
      {value} of 5{count !== undefined && `, ${count} ${count === 1 ? "review" : "reviews"}`}
    </span>
  );
}
export function saveFile(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
/** The invoice comes as HTML. Without allow-scripts nothing in it can run. */
export function Printable({ html, title, onClose }: { html: string; title: string; onClose(): void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div className="printable">
      <p className="row">
        <button type="button" className="button" onClick={() => frame.current?.contentWindow?.print()}>
          Print or save as PDF
        </button>
        <button type="button" className="text" onClick={onClose}>
          Close
        </button>
      </p>
      <iframe ref={frame} title={title} sandbox="allow-same-origin allow-modals" srcDoc={html} />
    </div>
  );
}
