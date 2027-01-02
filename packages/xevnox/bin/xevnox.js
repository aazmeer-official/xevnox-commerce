#!/usr/bin/env node
const command = process.argv[2];
if (command === "create") {
  process.argv.splice(2, 1);
  await import("../dist/create/bin/create-xevnox-app.js");
} else {
  if (!command || command === "help" || command === "--help")
    console.log("New shop: xevnox create <folder>             a website and its server, ready to start (--help lists the options)\n");
  await import("../dist/server/dist/cli.js");
}
