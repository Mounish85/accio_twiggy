import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRestrictions, effective } from "../src/lib/restrict.ts";

test("reads allergies, diet and price from chat, never loosening", () => {
  const a = parseRestrictions("I'm vegetarian, no peanuts, something under ₹300 in 30 minutes");
  assert.deepEqual(a, { allergens: ["peanut"], diet: "veg", maxTotal: 300 });
  const b = parseRestrictions("chinese food, I am allergic to soy and dairy", a);
  assert.deepEqual(b.allergens.sort(), ["dairy", "peanut", "soy"]);
  assert.equal(parseRestrictions("delivered within 30 min").maxTotal, undefined);
  assert.equal(effective({ diet: "jain", allergens: [], budget: 500 }, a).diet, "jain");
});
