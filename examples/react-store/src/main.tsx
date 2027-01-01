import "@fontsource-variable/saira/wdth.css";
import "./style.css";
import { CommerceProvider } from "@xevnox/commerce-react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";

// Emails and card payments lead to ordinary addresses such as /track?token=... This store routes by hash, so they are moved there.
// A hash is never sent to a server, which also keeps the token out of logs and Referer headers.
const fromEmail = location.pathname.match(/\/(track|verify-email|reset-password|order)$/);
if (fromEmail) history.replaceState(null, "", `/#/${fromEmail[1]}${location.search}`);

const config = { apiUrl: import.meta.env.VITE_COMMERCE_API_URL, publicKey: import.meta.env.VITE_COMMERCE_PUBLIC_KEY };
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CommerceProvider config={config}>
      <App />
    </CommerceProvider>
  </StrictMode>,
);
