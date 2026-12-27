import type { Store } from "./orders.ts";
import { effective } from "./restrict.ts";
import { blockReason, isOpen } from "./rules.ts";

export type Filters = { query?: string; restaurant?: string; cuisine?: string; veg_only?: boolean; max_price?: number;
  min_spice?: number; min_rating?: number; max_eta_minutes?: number };

/** No street address yet: the user is assumed to be at the centre of their city's restaurants. */
export function eta(s: Store, city: string, restaurantId: string, prep: number, at?: { lat?: number; lng?: number }) {
  const all = [...s.restaurants.values()].filter((r: any) => r.city === city) as any[];
  const r = s.restaurants.get(restaurantId) as any;
  const mean = (k: "lat" | "lng") => all.reduce((n, x) => n + x[k], 0) / all.length;
  const from = (lat: number, lng: number) => Math.hypot(r.lat - lat, (r.lng - lng) * Math.cos((r.lat * Math.PI) / 180)) * 111;
  let km = from(mean("lat"), mean("lng"));
  // Use the user's own location when it is plausibly in the same city.
  if (at?.lat !== undefined && at.lng !== undefined && from(at.lat, at.lng) < 50) km = from(at.lat, at.lng);
  return Math.round(prep + km * 3); // 3 min per km
}

export function search(s: Store, userId: string, f: Filters, now = new Date()) {
  const p = effective(s.profiles.get(userId)!, s.extras?.get(userId)) as any;
  // Models often put moods and meal names in `query`; only words that can be in a dish name are matched.
  const words = (f.query?.toLowerCase().match(/[a-z]+/g) ?? []);
  // The dataset has no category field, so "dessert" is matched on dish names.
  const dessert = words.some(w => /^(desserts?|sweets?)$/.test(w));
  const terms = words.filter(w => !/^(desserts?|sweets?)$/.test(w)).filter(w => !/^(spicy|teekha|light|heavy|lunch|dinner|breakfast|snacks?|food|meals?|dish(es)?|something|jain|veg|vegetarian|non|some|a)$/.test(w))
    .map(w => w.length > 3 ? w.replace(/s$/, "") : w);
  if (words.some(w => w === "spicy" || w === "teekha")) f = { ...f, min_spice: Math.max(f.min_spice ?? 0, 3) };
  const cuisines = new Set([...s.restaurants.values()].map((r: any) => r.cuisine.toLowerCase()));
  const cuisine = f.cuisine?.toLowerCase();
  return [...s.dishes.values()].flatMap((d: any) => {
    const r = s.restaurants.get(d.restaurantId) as any;
    if (r.city !== p.city || !isOpen(r, now) || blockReason(p, d)) return [];
    if (f.restaurant && !r.name.toLowerCase().includes(f.restaurant.toLowerCase())) return [];
    if (dessert && !/jamun|rasmalai|custard|chikki|brownie|kheer|halwa|jalebi|kulfi|cake|ice cream|payasam/i.test(d.name)) return [];
    if (!terms.every(w => d.name.toLowerCase().includes(w))) return [];
    if (cuisine && cuisines.has(cuisine) && r.cuisine.toLowerCase() !== cuisine) return [];
    if (f.veg_only && d.kind !== "veg") return [];
    if (d.price > (f.max_price ?? Infinity) || d.spice_level < (f.min_spice ?? 0) || r.rating < (f.min_rating ?? 0)) return [];
    const minutes = eta(s, p.city, r.id, d.prep_minutes, p);
    if (minutes > (f.max_eta_minutes ?? Infinity)) return [];
    return [{ dish_id: d.id, name: d.name, price: d.price, spice_level: d.spice_level, rating: d.rating,
      restaurant_id: r.id, restaurant: r.name, eta_minutes: minutes }];
  }).sort((a, b) => b.rating - a.rating).slice(0, 10);
}
