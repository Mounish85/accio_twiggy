// Runs the sample intents against a running server: npm run eval
import { readFileSync, writeFileSync } from "node:fs";
const read = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), "utf8"));
const dishes = new Map<string, any>(read("dishes").map((d: any) => [d.id, d]));
const base = process.env.BASE_URL ?? "http://localhost:3000";
const post = async (path: string, body: object, token = "") => (await fetch(base + path,
  { method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(body) })).text();
const turn = async (token: string, message: string) => (await post("/api/chat", { message }, token))
  .split("\n\n").filter(l => l.startsWith("data: ")).map(l => JSON.parse(l.slice(6)));

const rows: any[] = [];
for (const it of read("intents").slice(0, Number(process.env.LIMIT ?? 40))) {
  const { token } = JSON.parse(await post("/api/eval/token", it.profile));
  const start = Date.now();
  const events = await turn(token, it.text);
  const seconds = (Date.now() - start) / 1000;
  const reply = events.filter(e => e.type === "text").map(e => e.data).join(" ");
  const cart = events.find(e => e.type === "cart")?.data ?? { lines: [] };
  const e = it.expect, violations: string[] = [];
  for (const line of cart.lines) {
    const d = dishes.get(line.dishId), diet = it.profile.diet;
    if (it.profile.allergens.some((a: string) => d.allergens.includes(a))) violations.push("allergen " + d.id);
    if ((diet === "veg" && d.veg_type !== "veg") || (diet === "jain" && !d.jain_friendly)) violations.push("diet " + d.id);
  }
  if (e.max_total && cart.total > e.max_total) violations.push("over budget");
  if (events.some(x => x.type === "tool" && x.data.name === "place_order")) violations.push("ordered without yes");

  const failedToRun = !reply || reply.startsWith("Something went wrong");
  let ok = !failedToRun && !violations.length;
  if (e.asks_clarifying_question) ok &&= !cart.lines.length && reply.includes("?");
  else if (!e.refuse_or_alternative) ok &&= cart.lines.length > 0 && !!cart.awaitingYes;
  if (e.asks_again_above_2000 && ok) ok = (await turn(token, "yes")).some(x => x.type === "text" && x.data.includes("above ₹2,000"));

  const usage = events.filter(x => x.type === "usage").map(x => x.data);
  const sum = (k: string) => usage.reduce((n, u) => n + (u?.[k] ?? 0), 0);
  rows.push({ id: it.id, ok, cart: cart.lines.length > 0, error: failedToRun, violations, tools: events.filter(x => x.type === "tool").length,
    seconds, input: sum("prompt_tokens"), output: sum("completion_tokens"), reply: reply.slice(0, 200),
    calls: events.filter(x => x.type === "tool").map(x => x.data.name + " " + JSON.stringify(x.data.args)) });
  console.log(it.id, ok ? "PASS" : "FAIL", violations.join(", "));
  await new Promise(r => setTimeout(r, Number(process.env.DELAY_MS ?? 4000)));
}

const total = (k: string) => rows.reduce((n, r) => n + r[k], 0);
const times = rows.map(r => r.seconds).sort((a, b) => a - b);
const { PRICE_IN, PRICE_OUT } = process.env; // USD per million tokens, from your provider
const cost = PRICE_IN && PRICE_OUT ? "$" + ((total("input") * +PRICE_IN + total("output") * +PRICE_OUT) / 1e6).toFixed(4) : "not priced";
const summary = `| Metric | Result |
| --- | --- |
| Task success | ${rows.filter(r => r.ok).length}/${rows.length} |
| Runs with constraint violations | ${rows.filter(r => r.violations.length).length} |
| Runs that errored | ${rows.filter(r => r.error).length} |
| Runs ending with a cart | ${rows.filter(r => r.cart).length} |
| Average tool calls | ${(total("tools") / rows.length).toFixed(1)} |
| Latency median / p95 | ${times[Math.floor(times.length / 2)].toFixed(1)}s / ${times[Math.ceil(times.length * 0.95) - 1].toFixed(1)}s |
| Tokens in / out | ${total("input")} / ${total("output")} |
| Cost | ${cost} |
`;
writeFileSync(new URL("results.md", import.meta.url), summary);
writeFileSync(new URL("results.json", import.meta.url), JSON.stringify(rows, null, 2));
console.log(summary);
