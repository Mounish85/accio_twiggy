import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { seed } from "../db/seed.ts";
import { loadStore } from "../src/lib/data.ts";
import { load, save, type State } from "../src/lib/persist.ts";

const fresh = (): State => ({ store: loadStore(), tokens: new Map(), orders: new Map(), accounts: new Map() });

test("user, token, cart and order survive a restart", async () => {
  const db = new PGlite();
  await seed((q, p) => db.query(q, p), q => db.exec(q));
  const a = fresh(), user = crypto.randomUUID(), order = crypto.randomUUID();
  a.store.profiles.set(user, { diet: "veg", allergens: ["peanut"], city: "Pune", budget: 500 } as any);
  a.accounts.set("a@b.co", { userId: user, passwordHash: "x:y" });
  a.tokens.set("h", user);
  a.store.carts.set(user, { restaurantId: "R001", items: new Map([["D0001", 2]]) });
  a.orders.set(order, { userId: user, at: Date.now(), total: 10, cancelled: false, lines: [{ n: 1 }] });
  await save(fn => db.transaction(async t => fn((q, p) => t.query(q, p))) as Promise<void>, a, user);
  const b = fresh();
  await load((q, p) => db.query(q, p), b);
  assert.deepEqual(b.store.carts.get(user), a.store.carts.get(user));
  assert.deepEqual(b.orders.get(order), a.orders.get(order));
  assert.equal(b.tokens.get("h"), user);
  assert.equal(b.accounts.get("a@b.co")?.userId, user);
});
