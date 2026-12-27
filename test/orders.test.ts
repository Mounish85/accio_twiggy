import { test } from "node:test";
import assert from "node:assert/strict";
import { setItem, preview, place, type Store, type OrderError } from "../src/lib/orders.ts";
import type { Dish } from "../src/lib/rules.ts";

const noon = new Date("2026-12-26T06:30:00Z"); // 12:00 IST
const dish = (id: string, over: Partial<Dish> = {}): Dish =>
  ({ id, restaurantId: "r1", name: id, price: 200, kind: "veg", jain: false, allergens: [], ...over });
const store = (): Store => ({
  restaurants: new Map([["r1", { id: "r1", opens: "10:00", closes: "23:00" }]]),
  dishes: new Map([dish("paneer"), dish("satay", { allergens: ["Peanut"] }),
    dish("chicken", { kind: "nonveg" }), dish("mystery", { allergens: null }),
    dish("feast", { price: 1001 })].map(d => [d.id, d])),
  profiles: new Map(["a", "b"].map(u => [u, { diet: "veg" as const, allergens: ["peanut"], budget: 500 }])),
  carts: new Map(), confirmations: new Map() });
const fails = (fn: () => unknown, code: string) =>
  assert.throws(fn, (e: OrderError) => e.code === code);

test("blocks allergen, unknown allergen, diet and closed restaurant", () => {
  const s = store();
  fails(() => setItem(s, "a", "satay", 1, noon), "ALLERGEN");
  fails(() => setItem(s, "a", "mystery", 1, noon), "ALLERGEN_UNKNOWN");
  fails(() => setItem(s, "a", "chicken", 1, noon), "DIET");
  fails(() => setItem(s, "a", "paneer", 1, new Date("2026-12-26T20:00:00Z")), "RESTAURANT_CLOSED");
  fails(() => setItem(s, "a", "paneer", -1, noon), "BAD_QUANTITY");
});

test("confirmation is per user, single use, expiring and tied to the cart", () => {
  const s = store();
  setItem(s, "a", "paneer", 1, noon);
  const first = preview(s, "a", noon).confirmationId;
  fails(() => place(s, "b", first, noon), "BAD_CONFIRMATION");
  fails(() => place(s, "a", first, new Date(noon.getTime() + 600_000)), "BAD_CONFIRMATION");
  setItem(s, "a", "paneer", 2, noon);
  fails(() => place(s, "a", first, noon), "CART_CHANGED");
  const id = preview(s, "a", noon).confirmationId;
  assert.equal(place(s, "a", id, noon).total, 400);
  fails(() => place(s, "a", id, noon), "BAD_CONFIRMATION");
});

test("orders above 2000 need a second confirmation", () => {
  const s = store();
  setItem(s, "a", "feast", 2, noon);
  let next = "";
  assert.throws(() => place(s, "a", preview(s, "a", noon).confirmationId, noon),
    (e: OrderError) => { next = e.confirmationId!; return e.code === "HIGH_VALUE_CONFIRMATION_REQUIRED"; });
  assert.equal(place(s, "a", next, noon).total, 2002);
});

test("allergy added after adding to cart still blocks the order", () => {
  const s = store();
  setItem(s, "a", "paneer", 1, noon);
  s.profiles.get("a")!.allergens = ["dairy"];
  s.dishes.get("paneer")!.allergens = ["dairy"];
  fails(() => preview(s, "a", noon), "ALLERGEN");
});
