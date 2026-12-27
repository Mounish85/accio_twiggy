// Runs the chat loop against a scripted stand-in for the LLM (no API key needed).
import { createServer } from "node:http";
let step = 0;
createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  const last = JSON.parse(raw).messages.at(-1);
  const tool = (name: string, args: object) => ({ role: "assistant", tool_calls: [{ id: "c" + step, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
  const message = [() => tool("search_restaurants", { max_price: 300 }),
    () => tool("add_to_cart", { dish_id: JSON.parse(last.content).results[0].dish_id, quantity: 1 }),
    () => tool("preview_order", {}), () => ({ role: "assistant", content: "Reply yes to order." })][step++]();
  res.end(JSON.stringify({ choices: [{ message }] }));
}).listen(3222);
const base = "http://127.0.0.1:3111";
const { token } = await (await fetch(base + "/api/eval/token", { method: "POST", body: JSON.stringify({ diet: "veg", allergens: [], city: "Pune" }) })).json() as any;
for (const message of ["veg under 300", "yes"]) {
  const out = await (await fetch(base + "/api/chat", { method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify({ message }) })).text();
  console.log(out.split("\n\n").filter(Boolean).map(l => l.slice(6, 150)).join("\n"));
}
process.exit(0);
