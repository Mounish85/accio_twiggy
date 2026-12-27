import { randomUUID } from "node:crypto";
import { effective, type Extra } from "./restrict.ts";
import { blockReason, isOpen, type Dish, type Profile, type Restaurant } from "./rules.ts";

type Cart = { restaurantId: string; items: Map<string, number> };
type Confirmation = { userId: string; snapshot: string; expiresAt: number; highValueSeen: boolean };
// In-memory for now; these maps become Postgres tables.
export type Store = { restaurants: Map<string, Restaurant>; dishes: Map<string, Dish>;
  profiles: Map<string, Profile>; carts: Map<string, Cart>; confirmations: Map<string, Confirmation>; extras?: Map<string, Extra> };

export class OrderError extends Error {
  code: string; confirmationId?: string;
  constructor(code: string, confirmationId?: string) {
    super(code); this.code = code; this.confirmationId = confirmationId;
  }
}

function check(s: Store, userId: string, dishId: string, now: Date): Dish {
  const profile = s.profiles.get(userId), dish = s.dishes.get(dishId);
  if (!profile) throw new OrderError("NO_USER");
  if (!dish) throw new OrderError("NO_DISH");
  const reason = blockReason(effective(profile, s.extras?.get(userId)), dish);
  if (reason) throw new OrderError(reason);
  const r = s.restaurants.get(dish.restaurantId);
  if (!r || !isOpen(r, now)) throw new OrderError("RESTAURANT_CLOSED");
  return dish;
}

/** Sets the quantity of a dish; 0 removes it. */
export function setItem(s: Store, userId: string, dishId: string, qty: number, now = new Date()) {
  if (!Number.isInteger(qty) || qty < 0 || qty > 20) throw new OrderError("BAD_QUANTITY");
  let cart = s.carts.get(userId);
  if (qty === 0) { cart?.items.delete(dishId); return; }
  const dish = check(s, userId, dishId, now);
  if (cart?.items.size && cart.restaurantId !== dish.restaurantId) throw new OrderError("OTHER_RESTAURANT");
  if (!cart?.items.size) cart = { restaurantId: dish.restaurantId, items: new Map() };
  cart.items.set(dishId, qty);
  s.carts.set(userId, cart);
}

/** Re-checks every rule and describes the cart exactly as it would be ordered. */
function review(s: Store, userId: string, now: Date) {
  const cart = s.carts.get(userId);
  if (!cart?.items.size) throw new OrderError("EMPTY_CART");
  const lines = [...cart.items].sort().map(([id, qty]) => {
    const d = check(s, userId, id, now);
    return { dishId: id, name: d.name, qty, price: d.price };
  });
  const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const limit = s.extras?.get(userId)?.maxTotal;
  if (limit !== undefined && total > limit) throw new OrderError("OVER_STATED_PRICE_LIMIT");
  return { lines, total, snapshot: JSON.stringify(lines) };
}

function issue(s: Store, userId: string, snapshot: string, now: Date, highValueSeen: boolean) {
  const id = randomUUID();
  s.confirmations.set(id, { userId, snapshot, highValueSeen, expiresAt: now.getTime() + 600_000 });
  return id;
}

export function preview(s: Store, userId: string, now = new Date()) {
  const { lines, total, snapshot } = review(s, userId, now);
  return { lines, total, overBudget: total > s.profiles.get(userId)!.budget,
    confirmationId: issue(s, userId, snapshot, now, false) };
}

export function place(s: Store, userId: string, confirmationId: string, now = new Date()) {
  const c = s.confirmations.get(confirmationId);
  if (!c || c.userId !== userId || c.expiresAt <= now.getTime()) throw new OrderError("BAD_CONFIRMATION");
  const { lines, total, snapshot } = review(s, userId, now);
  if (snapshot !== c.snapshot) throw new OrderError("CART_CHANGED");
  s.confirmations.delete(confirmationId); // single use
  if (total > 2000 && !c.highValueSeen)
    throw new OrderError("HIGH_VALUE_CONFIRMATION_REQUIRED", issue(s, userId, snapshot, now, true));
  s.carts.delete(userId);
  return { orderId: randomUUID(), status: "PLACED" as const, lines, total };
}
