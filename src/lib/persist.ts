import type { Store } from "./orders.ts";

export type Order = { userId: string; at: number; total: number; cancelled: boolean; lines: object[] };
export type State = { store: Store; tokens: Map<string, string>; orders: Map<string, Order>;
  accounts: Map<string, { userId: string; passwordHash: string }> };
export type Query = (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
export type Tx = (fn: (q: Query) => Promise<void>) => Promise<void>;

/** Writes everything belonging to one user in a single transaction. */
export const save = (tx: Tx, s: State, userId: string) => tx(async q => {
  const p = s.store.profiles.get(userId)!;
  const [email, a] = [...s.accounts].find(([, v]) => v.userId === userId) ?? [null, null];
  await q(`insert into users (id,email,password_hash,diet,allergens,city,budget,address,lat,lng,approve_in_browser) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    on conflict (id) do update set diet=$4, allergens=$5, city=$6, budget=$7, address=$8`,
    [userId, email, a?.passwordHash ?? null, p.diet, p.allergens, (p as any).city, p.budget, (p as any).address ?? null, (p as any).lat ?? null, (p as any).lng ?? null, (p as any).approve_in_browser ?? null]);
  for (const [h, u] of s.tokens) if (u === userId)
    await q("insert into api_tokens values ($1,$2) on conflict do nothing", [h, u]);
  await q("delete from cart_items where user_id=$1", [userId]);
  for (const [dish, n] of s.store.carts.get(userId)?.items ?? [])
    await q("insert into cart_items values ($1,$2,$3)", [userId, dish, n]);
  await q("delete from confirmations where user_id=$1", [userId]);
  for (const [id, c] of s.store.confirmations) if (c.userId === userId)
    await q("insert into confirmations values ($1,$2,$3,$4,$5)", [id, userId, c.snapshot, c.highValueSeen, new Date(c.expiresAt)]);
  for (const [id, o] of s.orders) if (o.userId === userId)
    await q(`insert into orders (id,user_id,lines,total,placed_at,cancelled_at) values ($1,$2,$3,$4,$5,$6)
      on conflict (id) do update set cancelled_at=coalesce(orders.cancelled_at,$6)`,
      [id, userId, JSON.stringify(o.lines), o.total, new Date(o.at), o.cancelled ? new Date() : null]);
});

export async function load(q: Query, s: State) {
  for (const u of (await q("select * from users")).rows) {
    s.store.profiles.set(u.id, { diet: u.diet, allergens: u.allergens, city: u.city, budget: u.budget, address: u.address ?? undefined, lat: u.lat ?? undefined, lng: u.lng ?? undefined,
      approve_in_browser: u.approve_in_browser ?? undefined } as any);
    if (u.email) s.accounts.set(u.email, { userId: u.id, passwordHash: u.password_hash });
  }
  for (const t of (await q("select * from api_tokens")).rows) s.tokens.set(t.token_hash, t.user_id);
  for (const c of (await q("select * from cart_items")).rows) {
    const cart = s.store.carts.get(c.user_id) ?? { restaurantId: s.store.dishes.get(c.dish_id)!.restaurantId, items: new Map() };
    cart.items.set(c.dish_id, c.quantity);
    s.store.carts.set(c.user_id, cart);
  }
  for (const c of (await q("select * from confirmations")).rows) s.store.confirmations.set(c.id,
    { userId: c.user_id, snapshot: c.snapshot, highValueSeen: c.high_value_seen, expiresAt: +new Date(c.expires_at) });
  for (const o of (await q("select * from orders")).rows) s.orders.set(o.id,
    { userId: o.user_id, at: +new Date(o.placed_at), total: o.total, cancelled: !!o.cancelled_at, lines: o.lines });
}
