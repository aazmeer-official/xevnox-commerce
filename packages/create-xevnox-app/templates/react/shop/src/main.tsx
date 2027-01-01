import "./shop.css";
import { CommerceProvider } from "@xevnox/commerce-react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CommerceProvider config={{ apiUrl: import.meta.env.VITE_COMMERCE_API_URL, publicKey: import.meta.env.VITE_COMMERCE_PUBLIC_KEY }}>
      <App />
    </CommerceProvider>
  </StrictMode>,
);
