import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { chat, useSessionStore } from "./agent.ts";
import { dbSessions } from "./lib/history.ts";
import { allow } from "./lib/limit.ts";
import { parseRestrictions, effective } from "./lib/restrict.ts";
import { approvalPage, approved } from "./lib/approve.ts";
const GENIE_KEY = randomBytes(16).toString("hex"); // marks calls from our own agent
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { z } from "zod";
import { loadStore } from "./lib/data.ts";
import { setItem, preview, place, OrderError } from "./lib/orders.ts";
import { search } from "./lib/search.ts";
import { blockReason } from "./lib/rules.ts";
import { load, save, type Order, type State, type Tx } from "./lib/persist.ts";
import { hashPassword, checkPassword } from "./lib/auth.ts";

const s = loadStore();
s.extras = new Map(); // restrictions said in chat, kept while the server runs
const tokens = new Map<string, string>(); // sha256(token) -> userId
const orders = new Map<string, Order>();
const state: State = { store: s, tokens, orders, accounts: new Map() };

let persist = async (_user: string) => {}; // memory only without DATABASE_URL
if (process.env.DATABASE_URL) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  pool.on("error", e => console.error(e.message));
  await pool.query(`create table if not exists chat_sessions (user_id uuid primary key references users on delete cascade,
    history jsonb not null, pending text)`);
  await pool.query(`alter table users add column if not exists lat double precision,
    add column if not exists lng double precision, add column if not exists approve_in_browser boolean`);
  await load((q, p) => pool.query(q, p as any[]), state);
  useSessionStore(dbSessions((q, p) => pool.query(q, p as any[])));
  const tx: Tx = async fn => {
    const c = await pool.connect();
    try { await c.query("begin"); await fn((q, p) => c.query(q, p as any[])); await c.query("commit"); }
    catch (e) { await c.query("rollback"); throw e; }
    finally { c.release(); }
  };
  let queue = Promise.resolve(); // one writer at a time; assumes a single server instance
  persist = user => {
    const next = queue.then(() => save(tx, state, user));
    queue = next.catch(() => {});
    return next;
  };
}
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const status = (o: { at: number; cancelled: boolean }) =>
  o.cancelled ? "CANCELLED" : STAGES[Math.min(4, Math.floor((Date.now() - o.at) / 60_000))];
const myOrder = (user: string, id: string) => {
  const o = orders.get(id);
  if (!o || o.userId !== user) throw new OrderError("NO_ORDER");
  return o;
};

const lines = z.array(z.object({ dishId: z.string(), name: z.string(), qty: z.number(), price: z.number() }));
const cartOut = z.object({ lines, total: z.number() });
const orderOut = z.object({ orderId: z.string(), status: z.string(), total: z.number() });
const dishOut = z.object({ dish_id: z.string(), name: z.string(), price: z.number(), spice_level: z.number(),
  rating: z.number(), restaurant_id: z.string(), restaurant: z.string().optional(), eta_minutes: z.number().optional() });

function view(user: string) {
  const l = [...(s.carts.get(user)?.items ?? [])].map(([id, qty]) => {
    const d = s.dishes.get(id)!;
    return { dishId: id, name: d.name, qty, price: d.price };
  });
  return { lines: l, total: l.reduce((n, x) => n + x.price * x.qty, 0) };
}

function build(user: string, fromGenie: boolean) {
  const needsHuman = () => !fromGenie && !!(s.profiles.get(user) as any).approve_in_browser;
  const link = (id: string) => `${process.env.PUBLIC_URL ?? "http://localhost:" + PORT}/approve?id=${id}`;
  const server = new McpServer({ name: "twiggy", version: "0.1.0" });
  const handlers: Record<string, { input: z.ZodObject<any>; run: (a: any) => object }> = {};
  const tool = (name: string, description: string, input: z.ZodRawShape, output: z.ZodObject<any>, run: (a: any) => object) => {
    handlers[name] = { input: z.object(input), run };
    server.registerTool(name, { description, inputSchema: z.object(input), outputSchema: output }, async (a: any) => {
      try {
        const out = run(a) as Record<string, unknown>;
        return { content: [{ type: "text" as const, text: JSON.stringify(out) }], structuredContent: out };
      } catch (e) {
        if (!(e instanceof OrderError)) throw e;
        const id = e.confirmationId;
        const text = JSON.stringify({ error: e.code, confirmation_id: id, approval_url: id && needsHuman() ? link(id) : undefined });
        return { isError: true, content: [{ type: "text" as const, text }] };
      } finally {
        await persist(user);
      }
    });
  };
  const n = z.number().optional(), str = z.string().optional();
  const item = { dish_id: z.string(), quantity: z.number().int().min(0).max(20) };

  tool("search_restaurants", "Find dishes in the user's city. Results are already safe for their diet and allergies and from open restaurants. query matches words in the DISH NAME only (e.g. biryani): never put spicy, light, lunch, jain or veg in it. Use min_spice 3 (scale 0-5) for spicy.",
    { query: str, restaurant: str, cuisine: str, veg_only: z.boolean().optional(), max_price: n, min_spice: n, min_rating: n, max_eta_minutes: n },
    z.object({ results: z.array(dishOut) }), a => ({ results: search(s, user, a) }));
  tool("get_menu", "Dishes this user can safely eat at one restaurant.", { restaurant_id: z.string() },
    z.object({ dishes: z.array(dishOut) }), ({ restaurant_id }) => ({ dishes: [...s.dishes.values()]
      .filter((d: any) => d.restaurantId === restaurant_id && !blockReason(effective(s.profiles.get(user)!, s.extras!.get(user)), d))
      .map((d: any) => ({ dish_id: d.id, name: d.name, price: d.price, spice_level: d.spice_level, rating: d.rating, restaurant_id })) }));
  tool("add_to_cart", "Set a dish's quantity in the cart.", item, cartOut, a => (setItem(s, user, a.dish_id, a.quantity), view(user)));
  tool("update_cart_item", "Change a quantity; 0 removes.", item, cartOut, a => (setItem(s, user, a.dish_id, a.quantity), view(user)));
  tool("remove_from_cart", "Remove a dish.", { dish_id: z.string() }, cartOut, a => (setItem(s, user, a.dish_id, 0), view(user)));
  tool("view_cart", "Show the cart.", {}, cartOut, () => view(user));
  tool("preview_order", "Preview the cart and get a confirmation id. Show it to the user and wait for yes.", {},
    z.object({ lines, total: z.number(), overBudget: z.boolean(), confirmationId: z.string(), approvalUrl: z.string().optional() }), () => {
      const p = preview(s, user);
      return needsHuman() ? { ...p, approvalUrl: link(p.confirmationId) } : p;
    });
  tool("place_order", "Place the previewed order after the user says yes.", { confirmation_id: z.string() }, orderOut, a => {
    if (needsHuman() && !approved.has(a.confirmation_id)) throw new OrderError("APPROVAL_REQUIRED", a.confirmation_id);
    const o = place(s, user, a.confirmation_id);
    const extra = s.extras!.get(user);
    if (extra) extra.maxTotal = undefined; // a price limit is for one order
    orders.set(o.orderId, { userId: user, at: Date.now(), total: o.total, cancelled: false, lines: o.lines });
    return { orderId: o.orderId, status: o.status, total: o.total };
  });
  tool("track_order", "Order status.", { order_id: z.string() }, orderOut, ({ order_id }) => {
    const o = myOrder(user, order_id);
    return { orderId: order_id, status: status(o), total: o.total };
  });
  tool("cancel_order", "Cancel before preparation starts.", { order_id: z.string() }, orderOut, ({ order_id }) => {
    const o = myOrder(user, order_id);
    if (!["PLACED", "ACCEPTED"].includes(status(o)!)) throw new OrderError("TOO_LATE_TO_CANCEL");
    o.cancelled = true;
    return { orderId: order_id, status: "CANCELLED", total: o.total };
  });
  return Object.assign(server, { handlers });
}

const Profile = z.object({ diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]), allergens: z.array(z.string()),
  city: z.enum(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]), budget: z.number().int().positive().default(500), address: z.string().max(200).optional(),
  lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(), approve_in_browser: z.boolean().optional() });
const Login = z.object({ email: z.email(), password: z.string().min(8).max(100) });
const Signup = Login.extend({ profile: Profile });
const mcp = toNodeHandler(createMcpHandler(ctx => build(ctx.authInfo!.clientId, ctx.authInfo!.scopes.includes("genie"))));

const PORT = Number(process.env.PORT ?? 3000);
createServer(async (req, res) => {
  const reply = (code: number, body: object) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (req.method === "POST" && ["/api/eval/token", "/api/signup", "/api/login"].includes(req.url!)) {
    // The first forwarded address is the client behind Render's proxy. It can be spoofed, so this only slows abuse.
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",")[0].trim();
    if (!allow(`${req.url}:${ip}`, req.url === "/api/eval/token" ? 120 : 20)) return reply(429, { error: "TOO_MANY_REQUESTS" });
    let raw = "";
    for await (const c of req) if ((raw += c).length > 5000) return reply(413, { error: "TOO_LARGE" });
    let user: string = randomUUID();
    try {
      const body = JSON.parse(raw);
      if (req.url === "/api/eval/token") s.profiles.set(user, Profile.parse(body));
      else if (req.url === "/api/signup") {
        const { email, password, profile } = Signup.parse(body);
        if (state.accounts.has(email)) return reply(409, { error: "EMAIL_TAKEN" });
        s.profiles.set(user, profile);
        state.accounts.set(email, { userId: user, passwordHash: hashPassword(password) });
      } else {
        const { email, password } = Login.parse(body);
        const a = state.accounts.get(email);
        if (!a || !checkPassword(password, a.passwordHash)) return reply(401, { error: "BAD_LOGIN" });
        user = a.userId;
      }
    } catch { return reply(400, { error: "BAD_REQUEST" }); }
    const token = randomBytes(32).toString("hex");
    tokens.set(hash(token), user);
    try { await persist(user); } catch (e) { console.error(e); return reply(500, { error: "SAVE_FAILED" }); }
    return reply(200, { token });
  }
  if (req.method === "GET" && req.url === "/")
    return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(readFileSync(new URL("../public/index.html", import.meta.url)));
  if (req.method === "POST" && req.url === "/api/chat") {
    const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    const user = tokens.get(hash(token));
    if (!user) return reply(401, { error: "UNAUTHORIZED" });
    if (!allow(`chat:${user}`, 20)) return reply(429, { error: "TOO_MANY_REQUESTS" });
    let raw = "";
    for await (const c of req) if ((raw += c).length > 3000) return reply(413, { error: "TOO_LARGE" });
    let message: string, stream = false;
    try { const b = JSON.parse(raw); message = z.string().min(1).max(1000).parse(b.message); stream = b.stream === true; } catch { return reply(400, { error: "BAD_REQUEST" }); }
    s.extras!.set(user, parseRestrictions(message, s.extras!.get(user)));
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const emit = (type: string, data: unknown) => void res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
    try { await chat(user, token, `http://127.0.0.1:${PORT}/mcp`, message, emit, { genieKey: GENIE_KEY, stream }); }
    catch (e) { console.error(e); emit("text", "Something went wrong. Please try again."); }
    return res.end();
  }
  if (req.url!.split("?")[0] === "/approve") {
    if (req.method === "POST" && !allow(`approve:${req.socket.remoteAddress}`, 30)) return reply(429, { error: "TOO_MANY_REQUESTS" });
    return approvalPage(req, res, state);
  }
  // REST Commerce API: the same handlers and rules as the MCP tools.
  const url = new URL(req.url!, "http://x"), menu = url.pathname.match(/^\/api\/restaurants\/(\w+)\/menu$/),
    order = url.pathname === "/api/orders/preview" ? null : url.pathname.match(/^\/api\/orders\/([\w-]+)(\/cancel)?$/);
  const key = `${req.method} ${url.pathname}`;
  const name = menu && req.method === "GET" ? "get_menu" : order ? (order[2] ? req.method === "POST" && "cancel_order" : req.method === "GET" && "track_order")
    : ({ "GET /api/restaurants": "search_restaurants", "GET /api/cart": "view_cart", "POST /api/cart": "add_to_cart",
      "POST /api/orders/preview": "preview_order", "POST /api/orders": "place_order" } as Record<string, string>)[key];
  if (name) {
    const user = tokens.get(hash(req.headers.authorization?.replace(/^Bearer /, "") ?? ""));
    if (!user) return reply(401, { error: "UNAUTHORIZED" });
    let raw = "";
    for await (const c of req) if ((raw += c).length > 3000) return reply(413, { error: "TOO_LARGE" });
    try {
      const h = build(user, false).handlers[name];
      const query = Object.fromEntries([...url.searchParams].map(([k, v]) =>
        [k, v === "true" ? true : /^(max|min)_/.test(k) ? Number(v) : v]));
      const args = h.input.parse({ ...query, ...(raw ? JSON.parse(raw) : {}),
        ...(menu && { restaurant_id: menu[1] }), ...(order && { order_id: order[1] }) });
      try { return reply(200, h.run(args)); } finally { await persist(user); }
    } catch (e) {
      if (e instanceof OrderError) return reply(409, { error: e.code, confirmation_id: e.confirmationId });
      return reply(400, { error: "BAD_REQUEST" });
    }
  }
  if (req.url !== "/mcp") return reply(404, { error: "NOT_FOUND" });
  if (req.headers.origin && req.headers.origin !== process.env.ALLOWED_ORIGIN) return reply(403, { error: "BAD_ORIGIN" });
  const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
  const user = tokens.get(hash(token));
  if (!user) return reply(401, { error: "UNAUTHORIZED" });
  Object.assign(req, { auth: { token, clientId: user, scopes: req.headers["x-genie"] === GENIE_KEY ? ["genie"] : [] } });
  await mcp(req, res);
}).listen(PORT, () => console.log("Twiggy MCP on /mcp"));
