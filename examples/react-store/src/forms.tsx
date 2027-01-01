import type { CommerceError } from "@xevnox/commerce-react";
import { type ReactNode, useId, useRef } from "react";

export const Problem = ({ error }: { error: CommerceError | undefined }) => (error ? <p role="alert">{error.message}</p> : null);
/** All text fields of a form, without the empty ones. */
export const read = (form: HTMLFormElement): Record<string, string> =>
  Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim()] as const).filter(([, v]) => v));
export const day = (v: string) => new Date(v).toLocaleDateString("en-US", { dateStyle: "long" });

/** One input with its label. The hint describes the field and is not part of its name, so a screen reader says it after the label. */
export function Field({ label, hint, ...input }: { label: string; hint?: string } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="field">
      <label>
        {label}
        <input {...input} aria-describedby={hint && id} />
      </label>
      {hint && <small id={id}>{hint}</small>}
    </div>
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
export function Printable({ html, title, children }: { html: string; title: string; children?: ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <section className="printable">
      <p>
        <button type="button" onClick={() => frame.current?.contentWindow?.print()}>
          Print or save as PDF
        </button>{" "}
        {children}
      </p>
      <iframe ref={frame} title={title} sandbox="allow-same-origin allow-modals" srcDoc={html} />
    </section>
  );
}
