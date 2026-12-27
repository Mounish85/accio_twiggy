import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
const base = "http://localhost:3111";
const { token } = await (await fetch(base + "/api/eval/token", { method: "POST",
  body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" }) })).json() as any;
const c = new Client({ name: "smoke", version: "1" });
await c.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
console.log((await c.listTools()).tools.length, "tools");
const call = async (name: string, args: object) => (await c.callTool({ name, arguments: args as any })) as any;
const found = (await call("search_restaurants", { max_price: 300 })).structuredContent.results;
console.log(found.length, "results", found[0]);
if (found[0]) {
  await call("add_to_cart", { dish_id: found[0].dish_id, quantity: 1 });
  const p = (await call("preview_order", {})).structuredContent;
  console.log((await call("place_order", { confirmation_id: p.confirmationId })).structuredContent);
}
await c.close();
