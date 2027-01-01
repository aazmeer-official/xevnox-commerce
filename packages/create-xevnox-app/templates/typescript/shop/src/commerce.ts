import { createCommerce } from "@xevnox/commerce";

/** The whole connection to the server. It keeps cart, session and checkout in the browser's storage. Works the same in Vue, Svelte or anything else. */
export const commerce = createCommerce({
  apiUrl: import.meta.env.VITE_COMMERCE_API_URL,
  publicKey: import.meta.env.VITE_COMMERCE_PUBLIC_KEY,
});
