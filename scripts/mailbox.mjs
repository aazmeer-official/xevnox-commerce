// The inbox of the demo: it takes every email the demo server sends and shows it at http://localhost:8025. Nothing leaves this machine.
import { createServer } from "node:http";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";

const messages = [];
new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS", "AUTH"],
  onData: (stream, _session, done) =>
    simpleParser(stream).then(
      (m) => {
        messages.unshift({
          id: messages.length + 1,
          from: m.from?.text ?? "",
          to: m.to?.text ?? "",
          subject: m.subject ?? "",
          date: new Date().toISOString(),
          text: m.text ?? "",
          html: m.html || "",
        });
        messages.length = Math.min(messages.length, 500);
        done();
      },
      (e) => done(e),
    ),
}).listen(2525, "127.0.0.1");

const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const page = (
  title,
  body,
) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:900px;margin:32px auto;padding:0 16px}table{width:100%;border-collapse:collapse}
td,th{text-align:left;padding:8px 12px 8px 0;border-bottom:1px solid #ccc;vertical-align:top}iframe{width:100%;height:70vh;border:1px solid #ccc}</style></head><body>${body}</body></html>`;
createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const send = (type, body, status = 200) => res.writeHead(status, { "content-type": `${type}; charset=utf-8` }).end(body);
  if (url.pathname === "/messages") {
    const to = url.searchParams.get("to");
    return send("application/json", JSON.stringify(messages.filter((m) => !to || m.to.includes(to))));
  }
  const open = messages.find((m) => url.pathname === `/${m.id}`);
  if (open)
    // Links may leave the frame, scripts may not run.
    return send(
      "text/html",
      page(
        open.subject,
        `<p><a href="/">All emails</a></p><h1>${escapeHtml(open.subject)}</h1><p>From ${escapeHtml(open.from)}<br>To ${escapeHtml(open.to)}</p>
        <iframe title="Email" sandbox="allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" srcdoc="${escapeHtml(open.html.replace("<body", '<base target="_top"><body'))}"></iframe>`,
      ),
    );
  if (url.pathname !== "/") return send("text/plain", "Not found", 404);
  const rows = messages.map(
    (m) =>
      `<tr><td><a href="/${m.id}">${escapeHtml(m.subject)}</a></td><td>${escapeHtml(m.to)}</td><td>${escapeHtml(m.date.slice(11, 19))}</td></tr>`,
  );
  send(
    "text/html",
    page(
      "Demo inbox",
      `<h1>Demo inbox</h1>${rows.length ? `<table><tr><th>Subject</th><th>To</th><th>Time (UTC)</th></tr>${rows.join("")}</table>` : "<p>No emails yet. Place an order in one of the demo stores.</p>"}`,
    ),
  );
}).listen(8025, "127.0.0.1", () => console.log("Demo inbox: http://localhost:8025"));
