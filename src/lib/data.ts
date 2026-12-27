import { readFileSync } from "node:fs";
import type { Store } from "./orders.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));

export function loadStore(): Store {
  const restaurants = read("restaurants").map((r: any) => {
    const [opens, closes] = r.open_hours.split("-");
    return { ...r, opens, closes, open: r.is_open }; // description is never sent to a model
  });
  const dishes = read("dishes").map((d: any) => ({ ...d, restaurantId: d.restaurant_id, kind: d.veg_type, jain: d.jain_friendly }));
  return { restaurants: new Map(restaurants.map((r: any) => [r.id, r])), dishes: new Map(dishes.map((d: any) => [d.id, d])),
    profiles: new Map(), carts: new Map(), confirmations: new Map() };
}
