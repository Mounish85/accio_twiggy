export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type Dish = { id: string; restaurantId: string; name: string; price: number;
  kind: "veg" | "egg" | "nonveg"; jain: boolean; allergens: string[] | null };
export type Restaurant = { id: string; opens: string; closes: string; open?: boolean }; // "HH:MM", IST
export type Profile = { diet: Diet; allergens: string[]; budget: number };

/** Why this user must not get this dish, or null if it is allowed. */
export function blockReason(p: Profile, d: Dish): string | null {
  if (p.diet === "veg" && d.kind !== "veg") return "DIET";
  if (p.diet === "jain" && (d.kind !== "veg" || !d.jain)) return "DIET";
  if (p.diet === "eggetarian" && d.kind === "nonveg") return "DIET";
  if (p.allergens.length) {
    if (d.allergens === null) return "ALLERGEN_UNKNOWN"; // fail closed
    const norm = (a: string) => a.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/s$/, ""); // "Tree nuts" = tree_nut
    const mine = p.allergens.map(norm);
    if (d.allergens.some(a => mine.includes(norm(a)))) return "ALLERGEN";
  }
  return null;
}

/** Opening hours are IST even when the server runs in UTC. Handles past-midnight closing. */
export function isOpen(r: Restaurant, now: Date): boolean {
  if (r.open === false) return false;
  const ist = new Date(now.getTime() + 330 * 60_000);
  // EVAL_TIME_IST=13:00 fixes the clock for opening hours, for repeatable evals. Never set it on the live server.
  const t = process.env.EVAL_TIME_IST ?? ist.toISOString().slice(11, 16);
  return r.opens <= r.closes ? t >= r.opens && t < r.closes : t >= r.opens || t < r.closes;
}
