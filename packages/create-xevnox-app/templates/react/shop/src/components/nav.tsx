import { useSyncExternalStore } from "react";

/** A small router. Put react-router or another one here when the shop outgrows it. */
const subscribe = (notify: () => void) => {
  addEventListener("popstate", notify);
  return () => removeEventListener("popstate", notify);
};
export const useAddress = () => new URL(useSyncExternalStore(subscribe, () => location.href));
const go = (href: string) => {
  history.pushState(null, "", href);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
};
export const useGo = () => go;
export function Link({ href, ...rest }: { href: string } & React.ComponentProps<"a">) {
  return (
    <a
      href={href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // Opens a new tab, as everywhere.
        e.preventDefault();
        go(href);
      }}
      {...rest}
    />
  );
}
