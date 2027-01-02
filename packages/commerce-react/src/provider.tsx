"use client";
import { type Commerce, type CommerceConfig, CommerceError, createCommerce } from "@xevnox/commerce";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { QueryStore } from "./store.js";

export interface CommerceProviderProps {
  children?: ReactNode;
  /** Used to create the client. Changing apiUrl or publicKey creates a new client with an empty cache. */
  config?: CommerceConfig;
  /** Or pass a client you created yourself. */
  client?: Commerce;
}
interface Value {
  client: Commerce;
  store: QueryStore;
}
const Context = createContext<Value | null>(null);

/** Goes around your app. Give it a `config`, or a `client` that you created yourself. */
export function CommerceProvider({ children, config, client }: CommerceProviderProps) {
  if (!config === !client) throw new CommerceError("CONFIG_ERROR", "CommerceProvider needs either config or client", 0);
  // Depends on the values, not the object: an inline config must not recreate the client on every render.
  const value = useMemo<Value>(
    () => ({ client: client ?? createCommerce(config!), store: new QueryStore() }),
    [client, config?.apiUrl, config?.publicKey],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useContextValue(): Value {
  const value = useContext(Context);
  if (!value) throw new CommerceError("CONFIG_ERROR", "Wrap your app in <CommerceProvider> before using commerce hooks", 0);
  return value;
}
/** The underlying SDK client, for calls that have no hook. */
export const useCommerce = (): Commerce => useContextValue().client;
