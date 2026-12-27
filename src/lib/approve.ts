import type { IncomingMessage, ServerResponse } from "node:http";
import { checkPassword } from "./auth.ts";
import type { State } from "./persist.ts";

export const approved = new Set<string>(); // confirmation ids a signed-in human has approved
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** GET shows the form, POST checks the password and approves that one confirmation. */
export async function approvalPage(req: IncomingMessage, res: ServerResponse, state: State) {
  const send = (code: number, html: string) => res.writeHead(code, { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY" })
    .end(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font:16px system-ui;max-width:420px;margin:40px auto">${html}`);
  let raw = "";
  if (req.method === "POST") for await (const c of req) if ((raw += c).length > 2000) return send(413, "Too large");
  const form = new URLSearchParams(req.method === "POST" ? raw : req.url!.split("?")[1]);
  const id = form.get("id") ?? "", c = state.store.confirmations.get(id);
  if (!c || c.expiresAt <= Date.now()) return send(404, "This approval link has expired.");
  if (req.method === "POST") {
    const a = state.accounts.get(form.get("email") ?? "");
    if (!a || a.userId !== c.userId || !checkPassword(form.get("password") ?? "", a.passwordHash)) return send(401, "Wrong email or password.");
    approved.add(id);
    return send(200, "Approved. Go back to your assistant and ask it to place the order.");
  }
  const lines = JSON.parse(c.snapshot).map((l: any) => `<li>${esc(l.qty)} × ${esc(l.name)} ₹${esc(l.price)}</li>`).join("");
  return send(200, `<h2>Approve this order</h2><ul>${lines}</ul><form method="post" action="/approve"><input type="hidden" name="id" value="${esc(id)}">
    <p><input name="email" type="email" placeholder="email" required></p><p><input name="password" type="password" placeholder="password" required></p><button>Approve</button></form>`);
}
